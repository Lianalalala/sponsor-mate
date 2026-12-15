"use client";

// /import 的畫面（D-041）：選資料來源 → 欄位對應確認 → 開始整理（等待頁）→ 疑似重複頁（有才出現）→ 結果頁。
// 公關長只確認兩件事：欄位對應和疑似重複。其他能確定的列由伺服器直接寫進廠商名單。
// 上方的提示可以補寫舊資料封存區裡待處理的列（疑似重複、整理失敗、舊版匯入留下的）。
// 規則都在 lib/import/（純程式、有測試）；這裡只負責顯示、分批與呼叫 API。
// 伺服器寫入前會用試算表最新內容重算，不相信這裡算的結果。

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";

import { Button, Callout, Stepper } from "@/components/ui";
import { prepareSource } from "@/lib/import/classify";
import type { ColumnTarget, SourceMap } from "@/lib/import/column-map";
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
  uploadChunks,
  washInBatches,
  type AnalyzedSheet,
  type PendingGroup,
  type PendingState,
  type UploadSource,
} from "./import-client";
import MappingStep from "./mapping-step";
import { ResultView, WaitView, WritingView, type ResultNumbers, type WaitPhase } from "./progress-views";
import { muted } from "./ui";

type View =
  | { kind: "pick"; busy: string | null }
  | { kind: "mapping"; sheets: AnalyzedSheet[]; index: number; maps: SourceMap[] }
  | { kind: "wait"; title: string; firstStep: "讀取檔案" | "讀取暫存資料"; phase: WaitPhase; done: number; total: number }
  | { kind: "dupIntro"; groups: PendingGroup[]; written: number | null }
  | { kind: "dup"; groups: PendingGroup[]; blockers: GroupBlocker[] }
  | { kind: "writing" }
  | { kind: "result"; numbers: ResultNumbers; label: string }
  | { kind: "problem"; message: string; review: boolean };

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
  duplicateGroups: 0, duplicateRows: 0, failedRows: 0, noNameRows: 0, exactDuplicates: 0,
};
const sum = (summaries: ImportSummary[]) =>
  summaries.reduce((acc, s) => Object.fromEntries(Object.keys(acc).map((k) => [k, acc[k as keyof ImportSummary] + s[k as keyof ImportSummary]])) as unknown as ImportSummary, ZERO);

const STEPS = [{ label: "上傳檔案" }, { label: "確認欄位" }, { label: "整理" }, { label: "疑似重複" }, { label: "完成" }];

function stepOf(view: View): number {
  switch (view.kind) {
    case "pick": return 0;
    case "mapping": return 1;
    case "wait": case "writing": return 2;
    case "dupIntro": case "dup": return 3;
    case "result": return 4;
    default: return 0;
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

export default function ImportWorkspace() {
  const [view, setView] = useState<View>({ kind: "pick", busy: null });
  const [pending, setPending] = useState<PendingState | null>(null);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const flow = useRef<Flow | null>(null);
  const lastId = useRef(0);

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
  const working = view.kind === "wait" || view.kind === "writing";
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
    if (error instanceof ApiError && error.problem?.kind === "needs_review") {
      setView({ kind: "problem", message: error.problem.message, review: true });
    } else {
      setView({ kind: "problem", message: error instanceof Error ? error.message : "處理時發生錯誤，請再試一次。", review: false });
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
    setView({ kind: "writing" });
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
      await finish();
    } catch (error) {
      fail(error);
    }
  }

  // ---------- 上傳：清洗 → 寫入 ----------
  async function runUpload(sheets: AnalyzedSheet[], maps: SourceMap[]) {
    const prepared = sheets.map((sheet, i) => ({ map: maps[i], ...prepareSource(sheet.source, sheet.keys, sheet.rows, sheet.firstRowNumber) }));
    const rowsTotal = prepared.reduce((n, p) => n + p.rows.length, 0);
    const exactDuplicates = prepared.reduce((n, p) => n + p.exactDuplicates, 0);
    const title = `正在整理 ${rowsTotal + exactDuplicates} 列舊資料`;
    flow.current = { mode: "upload", batchIds: [], totalRows: rowsTotal + exactDuplicates, exactDuplicates, summaries: [] };
    const wait = (phase: WaitPhase, done: number) =>
      setView({ kind: "wait", title, firstStep: "讀取檔案", phase, done, total: rowsTotal });
    wait("wash", 0);
    try {
      const sources: UploadSource[] = [];
      let before = 0;
      for (const p of prepared) {
        const washed = await washInBatches(p.map, p.rows, (done) => wait("wash", before + done));
        before += p.rows.length;
        sources.push({ map: p.map, candidates: washed.candidates, failed: washed.failed, exactDuplicates: p.exactDuplicates });
      }
      wait("group", rowsTotal);
      const base = Math.max(Date.now(), lastId.current + 1000);
      const chunks = uploadChunks(sources, new Date(base));
      lastId.current = base + Math.max(chunks.length - 1, 0) * 1000;
      wait("write", rowsTotal);
      for (const chunk of chunks) {
        const summary = await commitUpload(chunk);
        flow.current.batchIds.push(chunk.batchId);
        flow.current.summaries.push(summary);
      }
      if (chunks.length === 0) return finish();
      await openDuplicates(true);
    } catch (error) {
      fail(error);
    }
  }

  // ---------- 補寫舊資料封存區：重新整理失敗的列、重新分類舊版匯入的列 → 疑似重複 ----------
  async function runArchive() {
    setView({ kind: "writing" });
    try {
      const state = await fetchPending();
      const total = pendingTotal(state.counts);
      flow.current = { mode: "staging", batchIds: [], totalRows: total, exactDuplicates: 0, summaries: [] };
      const rewashable = state.failed.filter((row) => row.map);
      const work = rewashable.length + state.counts.legacyRows;
      if (work > 0) {
        const title = `正在整理 ${work} 列暫存資料`;
        const wait = (phase: WaitPhase, done: number) =>
          setView({ kind: "wait", title, firstStep: "讀取暫存資料", phase, done, total: work });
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
        setView({ kind: "problem", message: "檔案裡沒有資料列，請確認後換一個檔案。", review: false });
        return;
      }
      setView({ kind: "mapping", sheets, index: 0, maps: [] });
    } catch (error) {
      fail(error);
    }
  }

  function confirmMapping(targets: ColumnTarget[]) {
    if (view.kind !== "mapping") return;
    const sheet = view.sheets[view.index];
    const maps = [...view.maps, { source: sheet.source, keys: sheet.keys, targets }];
    if (view.index + 1 < view.sheets.length) {
      setView({ ...view, index: view.index + 1, maps });
    } else {
      void runUpload(view.sheets, maps);
    }
  }

  const reset = () => {
    flow.current = null;
    setView({ kind: "pick", busy: null });
    loadPending();
  };

  return (
    <div>
      <Stepper steps={STEPS} current={stepOf(view)} />
      {view.kind === "pick" && (
        <>
          {pending && !view.busy && <PendingBanner pending={pending} onHandle={() => void runArchive()} />}
          {pendingError && <p className={`mt-4 text-table ${muted}`}>{pendingError}</p>}
          <p className={`mt-4 text-table ${muted}`}>
            只要確認廠商名稱、聯絡方式、備註各在舊表的哪一欄；有疑似重複的廠商時，再決定要不要合併。其他整理好的資料會直接寫進廠商名單，
            其他欄和整理不了的列會留在舊資料封存區。檔案只在處理當下讀進伺服器的記憶體，不會存在伺服器上。
          </p>
          {view.busy ? (
            <p role="status" className="mt-6 text-body font-medium text-text">{view.busy}</p>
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
                <p className="text-title font-medium text-text">把舊的招商名單拖到這裡，或點一下選擇檔案</p>
                <p className={`mt-2 text-table ${muted}`}>支援 .xlsx 和 .csv，可以一次選好幾個檔案；每個檔案上限 4 MB</p>
              </div>
            </div>
          )}
        </>
      )}

      {view.kind === "mapping" && (
        <MappingStep
          key={view.index}
          sheet={view.sheets[view.index]}
          index={view.index}
          total={view.sheets.length}
          onConfirm={confirmMapping}
          onCancel={reset}
        />
      )}

      {view.kind === "wait" && <WaitView {...view} />}
      {view.kind === "writing" && <WritingView text="處理中…" />}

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
          onSubmit={(decisions) => void submitDuplicates(view.groups, decisions)}
          onSkip={() => void finish()}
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
        <Callout tone="error" className="mt-5" action={!view.review ? <Button size="sm" onClick={reset}>回到開頭</Button> : undefined}>
          <p>{view.message}</p>
        </Callout>
      )}
    </div>
  );
}
