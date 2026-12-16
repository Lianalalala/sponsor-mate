"use client";

// /import 的畫面（D-041；GOAL-FIX F2 簡化）：上傳檔案 → 確認欄位（一頁看完全部）→ 整理（等待頁）→ 疑似重複頁（有才出現）→ 完成。
// 每一步都可以回上一步；已經開始寫入的就不能取消（畫面會說明原因）。
// 公關長只確認兩件事：欄位對應和疑似重複。其他能確定的列由伺服器直接寫進廠商名單。
// 上方的提示可以補寫舊資料封存區裡待處理的列（疑似重複、整理失敗、舊版匯入留下的）。
// 規則都在 lib/import/（純程式、有測試）；這裡只負責顯示、分批與呼叫 API。
// 伺服器寫入前會用試算表最新內容重算，不相信這裡算的結果。

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type ChangeEvent } from "react";

import { Button, Callout, Spinner, Stepper } from "@/components/ui";
import {
  batchProgress,
  emptyRunState,
  estimateRemainingMs,
  etaText,
  runBatches,
  splitBatches,
  type BatchProgress,
  type BatchRunState,
  type WashBatch,
} from "@/lib/import/batches";
import { prepareSource } from "@/lib/import/classify";
import type { SourceMap } from "@/lib/import/column-map";
import type { GroupBlocker, GroupDecision, ImportSummary } from "@/lib/import/vendor-plan";
import type { SourceRow } from "@/lib/import/vendor-row";

import DuplicateStep, { DuplicateIntro } from "./duplicate-step";
import {
  aiFieldsOf,
  analyzeFile,
  ApiError,
  batchIdAt,
  commitStaging,
  commitUpload,
  fetchPending,
  pendingTotal,
  collectWash,
  runOnce,
  uploadChunks,
  washInBatches,
  type WashChunkResult,
  type AnalyzedSheet,
  type PendingGroup,
  type PendingState,
  type UploadSource,
} from "./import-client";
import MappingStep, { type MappingResult } from "./mapping-step";
import { ResultView, WaitView, WashFailedView, WritingView, type ResultNumbers, type WaitPhase } from "./progress-views";
import { muted } from "./ui";

type View =
  | { kind: "pick"; busy: string | null }
  | { kind: "mapping"; sheets: AnalyzedSheet[] }
  | { kind: "wait"; title: string; firstStep: "讀取檔案" | "讀取暫存資料"; phase: WaitPhase; progress: WaitProgress; eta: string | null; write: WriteProgress | null }
  | { kind: "washFailed"; failed: { index: number; first: number; last: number; source: string }[]; doneRows: number }
  | { kind: "dupIntro"; groups: PendingGroup[]; written: number | null }
  /** error：送出後伺服器說「這批還沒寫入」的原因（例如格式不對）；決定都還在，可以改了再送 */
  | { kind: "dup"; groups: PendingGroup[]; blockers: GroupBlocker[]; error?: string }
  /** step：處理中時步驟條停在哪一步；沒給就停在上一個畫面的步驟 */
  | { kind: "writing"; step?: number }
  | { kind: "result"; numbers: ResultNumbers; label: string }
  | { kind: "problem"; message: string; tone: "error" | "warning" };

type WaitProgress = Pick<BatchProgress, "doneRows" | "totalRows">;
type WriteProgress = { done: number; total: number; chunks: number };

/** 上傳後的整理狀態：留著才能「只重試失敗的批次」，已完成的不重做 */
interface UploadWash {
  title: string;
  sheets: AnalyzedSheet[];
  prepared: { map: SourceMap; rows: SourceRow[]; exactDuplicates: number }[];
  batches: WashBatch<SourceRow>[];
  state: BatchRunState<WashChunkResult>;
}

/** 這次流程（上傳一次，或從封存區補寫一次）累積的結果 */
interface Flow {
  mode: "upload" | "staging";
  /** 上傳時寫入的批次編號：疑似重複頁和結果頁只看這幾批 */
  batchIds: string[];
  /** 上傳：這次的總列數；補寫：開始時封存區待處理的列數 */
  totalRows: number;
  exactDuplicates: number;
  summaries: ImportSummary[];
}

const ZERO: ImportSummary = {
  totalRows: 0, vendorsCreated: 0, vendorsUpdated: 0, writtenRows: 0, noContact: 0, stopContact: 0,
  duplicateGroups: 0, duplicateRows: 0, failedRows: 0, noNameRows: 0, droppedRows: 0, exactDuplicates: 0,
};
const sum = (summaries: ImportSummary[]) =>
  summaries.reduce((acc, s) => Object.fromEntries(Object.keys(acc).map((k) => [k, acc[k as keyof ImportSummary] + s[k as keyof ImportSummary]])) as unknown as ImportSummary, ZERO);

/** 步驟：疑似重複只在有的時候出現 */
function stepsFor(withDuplicates: boolean) {
  return [
    { label: "上傳檔案" }, { label: "確認欄位" }, { label: "整理" },
    ...(withDuplicates ? [{ label: "疑似重複" }] : []),
    { label: "完成" },
  ];
}

/** 這個畫面在步驟條的第幾步；處理中（沒指定）和出錯的畫面回傳 null＝停在上一個畫面的步驟 */
function stepOf(view: View, withDuplicates: boolean): number | null {
  switch (view.kind) {
    case "pick": return 0;
    case "mapping": return 1;
    case "wait": case "washFailed": return 2;
    case "dupIntro": case "dup": return 3;
    case "result": return withDuplicates ? 4 : 3;
    case "writing": return view.step ?? null;
    case "problem": return null;
  }
}

function PendingBanner({ pending, onHandle }: { pending: PendingState; onHandle: () => void }) {
  const { counts } = pending;
  const total = pendingTotal(counts);
  if (total === 0 && counts.unreadable === 0) return null;
  const parts = [
    `疑似重複 ${counts.duplicateRows} 列`,
    `整理失敗 ${counts.failedRows} 列`,
    ...(counts.legacyRows > 0 ? [`舊版匯入 ${counts.legacyRows} 列`] : []),
  ];
  return (
    <Callout
      tone="warning"
      className="mt-4"
      title={total > 0 ? `舊資料封存區有 ${total} 列待處理（${parts.join("、")}）` : undefined}
      action={total > 0 ? <Button size="sm" variant="primary" onClick={onHandle}>處理</Button> : undefined}
    >
      {counts.unreadable > 0 && <p>另有 {counts.unreadable} 列讀不出原始資料，不會處理，請聯絡專案開發者核對。</p>}
    </Callout>
  );
}

export default function ImportWorkspace({ blocked = false }: { blocked?: boolean }) {
  const router = useRouter();
  const [navigating, startTransition] = useTransition();
  // 「補寫剩下的」：核對後回到這裡，上傳同一份檔案時帶著中斷的批次編號（伺服器會再確認）
  const resumeParam = useSearchParams().get("resume");
  const resumeOf = resumeParam && /^IMP-[0-9]{8}-[0-9]{6}$/.test(resumeParam) ? resumeParam : null;
  const [skip, setSkip] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [view, setView] = useState<View>({ kind: "pick", busy: null });
  const [pending, setPending] = useState<PendingState | null>(null);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const flow = useRef<Flow | null>(null);
  const lastId = useRef(0);
  /** 這次上傳讀到的全部分頁（確認欄位頁「上一步」、整理中「取消」回來時用） */
  const analyzed = useRef<AnalyzedSheet[] | null>(null);
  /** 已經開始寫入社團資料庫：之後不能取消、不能點回前面的步驟 */
  const writeStarted = useRef(false);
  /** 整理中按了「取消」 */
  const cancelled = useRef(false);
  const [withDuplicates, setWithDuplicates] = useState(false);
  /**
   * 疑似重複頁的決定（群組簽章 → 決定）。放在這裡而不是疑似重複頁裡面：送出失敗、回到開頭再從上方提示進來，
   * 同一組（簽章相同）的決定都還在，不用全部重選。寫入成功的組才清掉。
   */
  const [dupDecisions, setDupDecisions] = useState<Record<string, GroupDecision>>({});
  /** 步驟條：處理中、出錯的畫面停在上一個畫面的步驟（React 的「依前一次 render 調整 state」寫法） */
  const [lastStep, setLastStep] = useState(0);
  const viewStep = stepOf(view, withDuplicates);
  if (viewStep !== null && viewStep !== lastStep) setLastStep(viewStep);
  const currentStep = viewStep ?? lastStep;

  /** 批次編號用時間做；同一秒內第二批往後加 1 秒，才不會撞號 */
  const nextBatchId = () => {
    const at = Math.max(Date.now(), lastId.current + 1000);
    lastId.current = at;
    return batchIdAt(new Date(at));
  };

  // 上方提示：每次回到開頭或寫入完成就重讀一次
  const [pendingVersion, setPendingVersion] = useState(0);
  const loadPending = useCallback(() => setPendingVersion((v) => v + 1), []);
  useEffect(() => {
    let alive = true;
    fetchPending().then(
      (state) => {
        if (!alive) return;
        setPending(state);
        setPendingError(null);
      },
      (error: unknown) => {
        if (alive) setPendingError(error instanceof Error ? error.message : "暫時讀不到舊資料封存區。");
      },
    );
    return () => {
      alive = false;
    };
  }, [pendingVersion]);

  // 清洗、寫入途中離開會中斷
  const working = view.kind === "wait" || view.kind === "writing" || view.kind === "washFailed";
  useEffect(() => {
    if (!working) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "整理還沒完成，離開會中斷";
      return "整理還沒完成，離開會中斷";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working]);

  function fail(error: unknown) {
    const problem = error instanceof ApiError ? error.problem : null;
    if (problem && problem.kind !== "error") {
      setView({ kind: "problem", message: problem.message, tone: "warning" });
      // 待核對：重新讀頁面，上方就會出現「核對這一批」的狀態卡（頁面不會鎖死）
      if (problem.kind === "needs_review") startTransition(() => router.refresh());
    } else {
      setView({ kind: "problem", message: error instanceof Error ? error.message : "處理時發生錯誤，請再試一次。", tone: "error" });
    }
  }

  // ---------- 結果頁：用封存區最新的待處理數驗算 ----------
  async function finish() {
    const current = flow.current!;
    setView({ kind: "writing" });
    try {
      const after = await fetchPending(current.mode === "upload" ? current.batchIds : []);
      const total = sum(current.summaries);
      const numbers: ResultNumbers = {
        totalRows: current.totalRows,
        vendorsCreated: total.vendorsCreated,
        vendorsUpdated: total.vendorsUpdated,
        noContact: total.noContact,
        stopContact: total.stopContact,
        writtenRows: total.writtenRows,
        duplicateGroups: after.counts.duplicateGroups,
        duplicateRows: after.counts.duplicateRows,
        failedRows: after.counts.failedRows,
        legacyRows: current.mode === "staging" ? after.counts.legacyRows : 0,
        noNameRows: total.noNameRows,
        droppedRows: total.droppedRows,
        exactDuplicates: current.exactDuplicates,
      };
      setView({ kind: "result", numbers, label: current.mode === "upload" ? "舊資料" : "封存區待處理資料" });
      loadPending();
    } catch (error) {
      fail(error);
    }
  }

  // ---------- 疑似重複頁 ----------
  async function openDuplicates(intro: boolean) {
    const current = flow.current!;
    try {
      const state = await fetchPending(current.mode === "upload" ? current.batchIds : []);
      if (state.groups.length === 0) return finish();
      setWithDuplicates(true);
      const written = sum(current.summaries);
      setView(intro
        ? { kind: "dupIntro", groups: state.groups, written: current.mode === "upload" ? written.vendorsCreated + written.vendorsUpdated : null }
        : { kind: "dup", groups: state.groups, blockers: [] });
    } catch (error) {
      fail(error);
    }
  }

  async function submitDuplicates(groups: PendingGroup[], decisions: Record<string, GroupDecision>) {
    const current = flow.current!;
    setView({ kind: "writing", step: 3 });
    try {
      const result = await commitStaging({
        batchId: nextBatchId(),
        include: ["duplicate"],
        decisions,
        ...(current.mode === "upload" ? { batchIds: current.batchIds } : {}),
      });
      if ("blockers" in result) {
        setView({ kind: "dup", groups, blockers: result.blockers });
        return;
      }
      current.summaries.push(result.summary);
      // 寫入成功的組不會再出現，決定可以清掉
      setDupDecisions((all) => Object.fromEntries(Object.entries(all).filter(([signature]) => !(signature in decisions))));
      await finish();
    } catch (error) {
      // 伺服器保證還沒寫入（例如格式不對）：留在疑似重複頁、決定都還在，改了可以直接再送
      const problem = error instanceof ApiError ? error.problem : null;
      if (problem?.kind === "error") {
        setView({ kind: "dup", groups, blockers: [], error: problem.message });
        return;
      }
      fail(error);
    }
  }

  // ---------- 上傳：整理（每批 50 列，失敗自動重試一次）→ 寫入 ----------
  const upload = useRef<UploadWash | null>(null);

  function showWait(current: UploadWash, phase: WaitPhase, write: WriteProgress | null = null) {
    const progress = batchProgress(current.batches, current.state.statuses);
    setView({
      kind: "wait",
      title: current.title,
      firstStep: "讀取檔案",
      phase,
      progress,
      eta: phase === "wash" ? etaText(estimateRemainingMs(current.state)) : null,
      write,
    });
  }

  async function runUpload(sheets: AnalyzedSheet[], maps: SourceMap[]) {
    const prepared = sheets.map((sheet, i) => ({ map: maps[i], ...prepareSource(sheet.source, sheet.keys, sheet.rows, sheet.firstRowNumber) }));
    const rowsTotal = prepared.reduce((n, p) => n + p.rows.length, 0);
    const exactDuplicates = prepared.reduce((n, p) => n + p.exactDuplicates, 0);
    const batches = splitBatches(prepared);
    upload.current = {
      title: `正在整理 ${rowsTotal + exactDuplicates} 列舊資料`,
      sheets,
      prepared,
      batches,
      state: emptyRunState(batches),
    };
    flow.current = { mode: "upload", batchIds: [], totalRows: rowsTotal + exactDuplicates, exactDuplicates, summaries: [] };
    writeStarted.current = false;
    await washUpload();
  }

  /** 跑還沒成功的批次（第一次＝全部；之後＝只有失敗的） */
  async function washUpload() {
    const current = upload.current!;
    cancelled.current = false;
    showWait(current, "wash");
    current.state = await runBatches(current.batches, (batch) => runOnce(current.prepared[batch.source].map, batch.rows), {
      state: current.state,
      shouldStop: () => cancelled.current,
      onUpdate: (state) => {
        current.state = state;
        if (!cancelled.current) showWait(current, "wash");
      },
    });
    // 取消：還沒寫入任何資料，回到確認欄位（畫面已經在 cancelWash 換好）
    if (cancelled.current) return;
    const progress = batchProgress(current.batches, current.state.statuses);
    if (progress.failed.length > 0) {
      setView({
        kind: "washFailed",
        failed: progress.failed.map((index) => {
          const batch = current.batches[index];
          return { index, first: batch.first, last: batch.last, source: current.prepared[batch.source].map.source };
        }),
        doneRows: progress.doneRows,
      });
      return;
    }
    await writeUpload();
  }

  /** 寫入：沒整理好的列寫進舊資料封存區「整理失敗」 */
  async function writeUpload() {
    const current = upload.current!;
    const record = flow.current!;
    try {
      writeStarted.current = true;
      showWait(current, "group");
      const sources: UploadSource[] = current.prepared.map((p, i) => ({
        map: p.map,
        ...collectWash(current.batches, current.state.results, i),
        exactDuplicates: p.exactDuplicates,
      }));
      const base = Math.max(Date.now(), lastId.current + 1000);
      const chunks = uploadChunks(sources, new Date(base)).map((chunk) => (resumeOf ? { ...chunk, resumeOf } : chunk));
      lastId.current = base + Math.max(chunks.length - 1, 0) * 1000;
      const total = chunks.reduce((n, c) => n + c.rows.length + c.failed.length, 0);
      let done = 0;
      showWait(current, "write", { done, total, chunks: chunks.length });
      for (const chunk of chunks) {
        const summary = await commitUpload(chunk);
        record.batchIds.push(chunk.batchId);
        record.summaries.push(summary);
        done += chunk.rows.length + chunk.failed.length;
        showWait(current, "write", { done, total, chunks: chunks.length });
      }
      showWait(current, "verify");
      if (chunks.length === 0) return finish();
      await openDuplicates(true);
    } catch (error) {
      fail(error);
    }
  }

  // ---------- 補寫舊資料封存區：重新整理失敗的列、重新分類舊版匯入的列 → 疑似重複 ----------
  async function runArchive() {
    setView({ kind: "writing", step: 2 });
    try {
      const state = await fetchPending();
      const total = pendingTotal(state.counts);
      flow.current = { mode: "staging", batchIds: [], totalRows: total, exactDuplicates: 0, summaries: [] };
      const rewashable = state.failed.filter((row) => row.map);
      const work = rewashable.length + state.counts.legacyRows;
      if (work > 0) {
        const title = `正在整理 ${work} 列暫存資料`;
        const wait = (phase: WaitPhase, done: number) =>
          setView({ kind: "wait", title, firstStep: "讀取暫存資料", phase, eta: null, write: null, progress: { doneRows: done, totalRows: work } });
        wait("wash", 0);
        const bySource = new Map<string, { map: SourceMap; rows: SourceRow[] }>();
        for (const row of rewashable) {
          const key = JSON.stringify(row.map);
          const entry = bySource.get(key) ?? { map: row.map!, rows: [] };
          entry.rows.push({ id: row.stagingId, rowNumber: row.rowNumber, source: row.source, raw: row.raw, stagingId: row.stagingId });
          bySource.set(key, entry);
        }
        const rewashed: { stagingId: string; ai: ReturnType<typeof aiFieldsOf> }[] = [];
        let before = 0;
        for (const { map, rows } of bySource.values()) {
          const washed = await washInBatches(map, rows, (done) => wait("wash", before + done));
          before += rows.length;
          for (const c of washed.candidates) rewashed.push({ stagingId: c.stagingId ?? c.id, ai: aiFieldsOf(c) });
        }
        wait("group", work);
        if (rewashed.length > 0 || state.counts.legacyRows > 0) {
          wait("write", work);
          const result = await commitStaging({ batchId: nextBatchId(), include: ["failed", "legacy"], rewashed });
          if ("summary" in result) flow.current.summaries.push(result.summary);
        }
      }
      await openDuplicates(false);
    } catch (error) {
      fail(error);
    }
  }

  // ---------- 略過：記下這個社團已略過匯入，回首頁 ----------
  async function skipImport() {
    setSkip({ busy: true, error: null });
    try {
      const response = await fetch("/api/import/skip", { method: "POST" });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!response.ok || body?.ok !== true) throw new Error(body?.message || "暫時記不下來，請稍後再試一次。");
      startTransition(() => router.push("/dashboard"));
    } catch (error) {
      setSkip({ busy: false, error: error instanceof Error ? error.message : "暫時記不下來，請稍後再試一次。" });
    }
  }

  // ---------- 選檔 ----------
  async function onPickFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length === 0) return;
    setView({ kind: "pick", busy: "正在讀檔，請 AI 判斷每一欄的用途…" });
    try {
      const sheets: AnalyzedSheet[] = [];
      const used = new Set<string>();
      for (const file of files) {
        for (const sheet of await analyzeFile(file)) {
          let source = sheet.source;
          for (let n = 2; used.has(source); n++) source = `${sheet.source} (${n})`;
          used.add(source);
          sheets.push({ ...sheet, source });
        }
      }
      if (sheets.length === 0) {
        setView({ kind: "problem", message: "檔案裡沒有資料列，請確認後換一個檔案。", tone: "error" });
        return;
      }
      analyzed.current = sheets;
      setView({ kind: "mapping", sheets });
    } catch (error) {
      fail(error);
    }
  }

  function confirmMapping(result: MappingResult) {
    const maps: SourceMap[] = result.sheets.map((sheet, i) => ({ source: sheet.source, keys: sheet.keys, targets: result.targets[i] }));
    void runUpload(result.sheets, maps);
  }

  /** 整理中按「取消」：還沒開始寫入才可以；剩下的批次不跑，回到確認欄位 */
  function cancelWash() {
    if (writeStarted.current || !analyzed.current) return;
    cancelled.current = true;
    upload.current = null;
    flow.current = null;
    setView({ kind: "mapping", sheets: analyzed.current });
  }

  const reset = () => {
    flow.current = null;
    upload.current = null;
    analyzed.current = null;
    writeStarted.current = false;
    setWithDuplicates(false);
    setView({ kind: "pick", busy: null });
    loadPending();
  };

  /** 進度條上點回前面的步驟：只有還沒開始寫入時可以（上傳檔案、確認欄位） */
  const canGoBack = (index: number) =>
    !writeStarted.current && (view.kind === "mapping" || view.kind === "wait" || view.kind === "washFailed") &&
    (index === 0 || (index === 1 && analyzed.current !== null && view.kind !== "mapping"));
  const goBack = (index: number) => {
    if (index === 0) {
      cancelled.current = true;
      reset();
    } else if (view.kind === "wait") cancelWash();
    else if (analyzed.current) setView({ kind: "mapping", sheets: analyzed.current });
  };

  return (
    <div>
      <Stepper steps={stepsFor(withDuplicates)} current={currentStep} onSelect={{ canSelect: canGoBack, select: goBack }} />
      {view.kind === "pick" && (
        <>
          {pending && !view.busy && !blocked && <PendingBanner pending={pending} onHandle={() => void runArchive()} />}
          {pendingError && <p className={`mt-4 text-table ${muted}`}>{pendingError}</p>}

          {resumeOf && !blocked && !view.busy && (
            <Callout tone="info" className="mt-4" title="補寫剩下的">
              <p>請重新選擇同一份檔案。上一批已經寫進去的同名廠商不會重複寫，只會補上還沒寫進去的。</p>
            </Callout>
          )}
          {blocked ? (
            <p className={`mt-6 text-table ${muted}`}>先處理上方這一批，核對完就可以繼續匯入。你仍然可以在「紀錄」分頁查看之前的匯入。</p>
          ) : view.busy ? (
            <p role="status" className="mt-6 flex items-center gap-2 text-body font-medium text-text"><Spinner />{view.busy}</p>
          ) : (
            <div className="relative mt-6 rounded-card border border-dashed border-border-strong bg-surface hover:border-rose has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-rose">
              <input
                type="file"
                accept=".xlsx,.csv"
                multiple
                aria-label="選擇舊資料檔案"
                onChange={(event) => void onPickFiles(event)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
              <div className="px-6 py-16 text-center">
                <p className="text-title font-medium text-text">上傳舊的招商名單（.xlsx、.csv）</p>
                <p className={`mt-2 text-table ${muted}`}>拖到這裡或點一下選擇檔案；可以一次選好幾個檔案，每個檔案上限 4 MB。檔案只在處理當下讀進伺服器的記憶體，不會存在伺服器上。</p>
              </div>
            </div>
          )}
          {!blocked && !view.busy && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button variant="ghost" loading={skip.busy || navigating} onClick={() => void skipImport()}>沒有舊資料，略過</Button>
              <span className="text-caption text-text-faint">之後想匯入，隨時可以從側邊欄「匯入舊資料」回來。</span>
              {skip.error && <p role="alert" className="w-full text-table text-red-fg">{skip.error}</p>}
            </div>
          )}
        </>
      )}

      {view.kind === "mapping" && (
        <MappingStep sheets={view.sheets} onConfirm={confirmMapping} onBack={reset} />
      )}

      {view.kind === "wait" && <WaitView {...view} onCancel={flow.current?.mode === "upload" ? cancelWash : undefined} />}
      {view.kind === "writing" && <WritingView text="處理中…" />}
      {view.kind === "washFailed" && (
        <WashFailedView
          failed={view.failed}
          doneRows={view.doneRows}
          onRetry={() => void washUpload()}
          onContinue={() => void writeUpload()}
          onBack={() => analyzed.current && setView({ kind: "mapping", sheets: analyzed.current })}
        />
      )}

      {view.kind === "dupIntro" && (
        <DuplicateIntro
          groups={view.groups.length}
          written={view.written}
          onStart={() => setView({ kind: "dup", groups: view.groups, blockers: [] })}
          onSkip={() => void finish()}
        />
      )}
      {view.kind === "dup" && (
        <DuplicateStep
          groups={view.groups}
          blockers={view.blockers}
          error={view.error}
          decisions={dupDecisions}
          onDecisionsChange={setDupDecisions}
          onSubmit={(decisions) => void submitDuplicates(view.groups, decisions)}
          onSkip={() => void finish()}
          onBack={() => setView({ kind: "dupIntro", groups: view.groups, written: flow.current?.mode === "upload" ? (() => { const w = sum(flow.current!.summaries); return w.vendorsCreated + w.vendorsUpdated; })() : null })}
        />
      )}

      {view.kind === "result" && (
        <ResultView
          numbers={view.numbers}
          label={view.label}
          onHandleDuplicates={() => void openDuplicates(false)}
          onRewash={() => void runArchive()}
        />
      )}

      {view.kind === "problem" && (
        <Callout tone={view.tone} className="mt-5" action={<Button size="sm" onClick={reset}>回到開頭</Button>}>
          <p>{view.message}</p>
        </Callout>
      )}
    </div>
  );
}
