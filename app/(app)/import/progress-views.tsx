"use client";

// 等待頁與結果頁（D-041 第 3、5 步）。只負責顯示；數字由 import-workspace 算好傳進來。

import Link from "next/link";

import { Button, ButtonLink, Callout, IconCheck, ProgressBar, SectionLabel, Spinner, StepList } from "@/components/ui";
import { progressText, type BatchProgress } from "@/lib/import/batches";
import { failedRowsText } from "@/lib/import/sheet-groups";
import { importDoneHref } from "@/lib/import/result-link";

import { alertBox, muted, textLink } from "./ui";

export type WaitPhase = "wash" | "group" | "write" | "verify";

const PHASES: WaitPhase[] = ["wash", "group", "write", "verify"];
const PHASE_LABELS: Record<WaitPhase, string> = {
  wash: "整理（清洗、拆解聯絡資訊）",
  group: "檢查重複",
  write: "寫入廠商名單",
  verify: "封存舊資料、核對結果",
};

/**
 * 第 3 步等待頁（M4；F2）：只顯示「已整理 150／396 列」、進度條、預估剩餘時間，不提批次（內部照樣每批 50 列）。
 * 寫入這一段分好幾次時顯示「已寫入 X／Y 列」；其他步驟完成的打勾。
 * 還沒開始寫入可以取消（回到確認欄位）；開始寫入後按鈕停用並說明原因。
 */
export function WaitView({
  title,
  firstStep,
  phase,
  progress,
  eta,
  write,
  onCancel,
}: {
  title: string;
  firstStep: "讀取檔案" | "讀取暫存資料";
  phase: WaitPhase;
  progress: Pick<BatchProgress, "doneRows" | "totalRows">;
  eta: string | null;
  write: { done: number; total: number; chunks: number } | null;
  /** 沒傳＝這個流程不能取消 */
  onCancel?: () => void;
}) {
  const current = PHASES.indexOf(phase) + 1;
  const steps = [{ label: firstStep }, ...PHASES.map((p) => ({ label: PHASE_LABELS[p] }))];
  const writing = phase === "write" && write && write.chunks > 1;
  const cancellable = phase === "wash";
  return (
    <section className="mt-5 rounded-card border border-border bg-canvas px-5 py-5" aria-live="polite">
      <h2 className="text-title font-semibold text-text">{title}</h2>
      <div className="mt-4">
        <p className="text-table font-medium tabular-nums text-text">
          {writing ? `已寫入 ${write.done}／${write.total} 列` : progressText(progress)}
        </p>
        <ProgressBar
          className="mt-2"
          label={writing ? "寫入進度" : "整理進度"}
          value={writing ? write.done : progress.doneRows}
          max={writing ? write.total : progress.totalRows}
        />
        {phase === "wash" && eta && <p className="mt-1.5 text-caption text-text-muted">{eta}</p>}
      </div>
      <StepList className="mt-5" steps={steps} current={current} />
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {onCancel && (
          <Button variant="ghost" size="sm" disabled={!cancellable} onClick={onCancel}>取消</Button>
        )}
        <p className={`text-table ${muted}`}>
          {onCancel && !cancellable ? "已經開始寫入社團資料庫，不能取消，請等它完成（不要關閉這個頁面）。" : "整理中請不要關閉這個頁面"}
          {onCancel && cancellable && "；按「取消」會回到確認欄位，還沒寫入任何資料。"}
        </p>
      </div>
    </section>
  );
}

/** 整理完有些列沒整理好（已經自動重試過一次）：說哪幾列，可以只重試那幾列（F2：不提批次） */
export function WashFailedView({
  failed,
  doneRows,
  onRetry,
  onContinue,
  onBack,
}: {
  failed: { index: number; first: number; last: number; source: string }[];
  doneRows: number;
  onRetry: () => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const rows = failed.reduce((n, b) => n + b.last - b.first + 1, 0);
  const multiple = new Set(failed.map((b) => b.source)).size > 1;
  return (
    <section className="mt-5 rounded-card border border-border bg-canvas px-5 py-5">
      <h2 className="text-title font-semibold text-text">{failedRowsText(failed, multiple)}</h2>
      <p className={`mt-1 text-body ${muted}`}>
        已經自動重試過一次。其他 {doneRows} 列已整理好，重試時不會重做。還沒有寫入任何資料。
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="ghost" onClick={onBack}>上一步</Button>
        <Button variant="primary" onClick={onRetry}>重試這 {rows} 列</Button>
        <Button onClick={onContinue}>先寫入整理好的列</Button>
      </div>
      <p className={`mt-3 text-table ${muted}`}>選「先寫入」的話，沒整理好的列會留在舊資料封存區「整理失敗」，之後可以從這一頁上方的提示重新整理。</p>
    </section>
  );
}

/** 疑似重複頁按「寫入」後的短等待畫面 */
export function WritingView({ text = "正在寫入廠商名單…" }: { text?: string }) {
  return (
    <section className="mt-5 flex items-start gap-3 rounded-card border border-border bg-canvas px-5 py-5" aria-live="polite">
      <Spinner className="mt-1 text-text-muted" />
      <div>
        <p className="text-body font-medium text-text">{text}</p>
        <p className={`mt-1 text-table ${muted}`}>寫入中請不要關閉這個頁面</p>
      </div>
    </section>
  );
}

export interface ResultNumbers {
  /** 標題的總列數 */
  totalRows: number;
  vendorsCreated: number;
  vendorsUpdated: number;
  noContact: number;
  stopContact: number;
  writtenRows: number;
  duplicateGroups: number;
  duplicateRows: number;
  failedRows: number;
  /** 舊版匯入留下、這次沒處理到的列（只有補寫時才有） */
  legacyRows: number;
  noNameRows: number;
  /** 疑似重複頁選「不同廠商」時名稱留空、選擇不匯入的列 */
  droppedRows: number;
  exactDuplicates: number;
}

/** 寫進廠商名單的列＋留在封存區的列＋去除的重複列＝總列數 */
export function resultBalanced(n: ResultNumbers): boolean {
  return n.writtenRows + n.duplicateRows + n.failedRows + n.legacyRows + n.noNameRows + n.droppedRows + n.exactDuplicates === n.totalRows;
}

export function ResultView({
  numbers,
  label,
  onHandleDuplicates,
  onRewash,
}: {
  numbers: ResultNumbers;
  /** 例如「舊資料」「封存區待處理資料」 */
  label: string;
  onHandleDuplicates?: () => void;
  onRewash?: () => void;
}) {
  const n = numbers;
  if (!resultBalanced(n)) {
    return (
      <section role="alert" className={`mt-5 ${alertBox}`}>
        <p className="font-medium">匯入結果的列數對不上</p>
        <p className="mt-1">
          寫進廠商名單 {n.writtenRows} 列＋留在舊資料封存區 {n.duplicateRows + n.failedRows + n.legacyRows + n.noNameRows + n.droppedRows} 列＋去除的重複 {n.exactDuplicates} 列，
          不等於總共 {n.totalRows} 列。請不要重新匯入同一份檔案，先聯絡專案開發者核對。
        </p>
        <Link href="/dashboard" className={`mt-3 inline-block ${textLink}`}>回首頁</Link>
      </section>
    );
  }
  const nothing = n.vendorsCreated + n.vendorsUpdated === 0;
  const reasons = [
    n.duplicateRows > 0 && `有 ${n.duplicateRows} 列是疑似重複，還在等你決定`,
    n.failedRows > 0 && `有 ${n.failedRows} 列整理失敗`,
    n.noNameRows > 0 && `有 ${n.noNameRows} 列缺廠商名稱`,
    n.droppedRows > 0 && `有 ${n.droppedRows} 列你選擇不匯入`,
    n.exactDuplicates > 0 && `有 ${n.exactDuplicates} 列跟其他列完全相同，已去除`,
    n.legacyRows > 0 && `有 ${n.legacyRows} 列舊版匯入的資料還沒處理`,
  ].filter(Boolean) as string[];
  const archived = n.duplicateRows + n.failedRows + n.legacyRows + n.noNameRows + n.droppedRows + n.exactDuplicates;

  return (
    <section className="mt-5 rounded-card border border-border bg-canvas px-5 py-5">
      {nothing ? (
        <Callout tone="warning" title="沒有資料寫進廠商名單">
          <ul className="list-disc pl-5">
            {(reasons.length > 0 ? reasons : ["這次沒有可以寫入的列"]).map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        </Callout>
      ) : (
        <h2 className="flex items-center gap-2 text-title font-semibold text-text">
          <span className="flex size-6 items-center justify-center rounded-full bg-green-bg text-green-fg"><IconCheck size={14} /></span>
          匯入完成<span className={`text-body font-normal ${muted}`}>{n.totalRows} 列{label}</span>
        </h2>
      )}

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <SectionLabel>廠商名單</SectionLabel>
          <ul className="mt-1.5 space-y-1 text-body text-text">
            <li>新增 <span className="font-semibold tabular-nums">{n.vendorsCreated}</span> 家</li>
            <li>更新 <span className="tabular-nums">{n.vendorsUpdated}</span> 家既有廠商</li>
            {n.noContact > 0 && (
              <li className="flex flex-wrap items-center gap-x-3">
                其中 {n.noContact} 家沒有聯絡方式
                <Link href="/workspace/vendors" className={textLink}>去廠商名單補</Link>
              </li>
            )}
            {n.stopContact > 0 && <li>其中 {n.stopContact} 家已標記停止聯絡</li>}
          </ul>
        </div>

        {archived > 0 && (
          <div>
            <SectionLabel>舊資料封存區</SectionLabel>
            <ul className="mt-1.5 space-y-1 text-body text-text">
              {n.duplicateRows > 0 && (
                <li className="flex flex-wrap items-center gap-x-3">
                  疑似重複待處理：{n.duplicateGroups} 組（{n.duplicateRows} 列）
                  {onHandleDuplicates && <button type="button" className={textLink} onClick={onHandleDuplicates}>現在處理</button>}
                </li>
              )}
              {n.failedRows > 0 && (
                <li className="flex flex-wrap items-center gap-x-3">
                  整理失敗：{n.failedRows} 列
                  {onRewash && <button type="button" className={textLink} onClick={onRewash}>重新整理</button>}
                </li>
              )}
              {n.legacyRows > 0 && <li>舊版匯入、還沒處理：{n.legacyRows} 列</li>}
              {n.noNameRows > 0 && <li>缺廠商名稱，無法匯入：{n.noNameRows} 列</li>}
              {n.droppedRows > 0 && <li>名稱留空、選擇不匯入：{n.droppedRows} 列</li>}
              {n.exactDuplicates > 0 && <li>程式自動去除完全相同的列：{n.exactDuplicates} 列</li>}
            </ul>
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <ButtonLink variant="primary" href={importDoneHref(n.vendorsCreated)}>回首頁，建立第一個活動</ButtonLink>
        <ButtonLink href="/workspace/vendors">看廠商名單</ButtonLink>
      </div>
    </section>
  );
}
