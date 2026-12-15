"use client";

// 等待頁與結果頁（D-041 第 3、5 步）。只負責顯示；數字由 import-workspace 算好傳進來。

import Link from "next/link";

import { alertBox, buttonPrimary, buttonSecondary, muted } from "./ui";

export type WaitPhase = "wash" | "group" | "write";

const PHASES: WaitPhase[] = ["wash", "group", "write"];

/** 第 3 步等待頁。只有清洗這一段依列數算進度，其他步只顯示勾勾 */
export function WaitView({
  title,
  firstStep,
  phase,
  done,
  total,
}: {
  title: string;
  firstStep: "讀取檔案" | "讀取暫存資料";
  phase: WaitPhase;
  done: number;
  total: number;
}) {
  const current = PHASES.indexOf(phase);
  const mark = (step: WaitPhase) => {
    const at = PHASES.indexOf(step);
    return at < current ? "✓" : at === current ? "●" : "○";
  };
  const percent = total === 0 ? 100 : Math.round((Math.min(done, total) / total) * 100);
  return (
    <section className="mt-6 rounded-card border border-border bg-canvas px-5 py-5" aria-live="polite">
      <h2 className="text-title font-semibold">{title}</h2>
      <div className="mt-4 flex items-center gap-4">
        <div
          role="progressbar"
          aria-label="清洗進度"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={Math.min(done, total)}
          className="h-3 flex-1 overflow-hidden rounded-full bg-subtle"
        >
          <div className="h-full bg-rose transition-[width]" style={{ width: `${percent}%` }} />
        </div>
        <p className="shrink-0 tabular-nums">
          {Math.min(done, total)} / {total} 列
        </p>
      </div>
      <ul className="mt-5 space-y-1.5">
        <li>✓ {firstStep}</li>
        <li className={phase === "wash" ? "font-medium text-rose-strong" : ""}>
          {mark("wash")} 清洗、拆解聯絡資訊{phase === "wash" ? `（${Math.min(done, total)} / ${total}）` : ""}
        </li>
        <li className={phase === "group" ? "font-medium text-rose-strong" : ""}>{mark("group")} 比對疑似重複</li>
        <li className={phase === "write" ? "font-medium text-rose-strong" : ""}>{mark("write")} 寫入資料庫中</li>
      </ul>
      <p className={`mt-5 ${muted}`}>整理中請不要關閉這個頁面</p>
    </section>
  );
}

/** 疑似重複頁按「寫入」後的短等待畫面 */
export function WritingView({ text = "正在寫入廠商名單…" }: { text?: string }) {
  return (
    <section className="mt-6 rounded-card border border-border bg-canvas px-5 py-5" aria-live="polite">
      <p className="font-medium text-rose-strong">{text}</p>
      <p className={`mt-2 ${muted}`}>寫入中請不要關閉這個頁面</p>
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
  exactDuplicates: number;
}

/** 寫進廠商名單的列＋留在封存區的列＋去除的重複列＝總列數 */
export function resultBalanced(n: ResultNumbers): boolean {
  return n.writtenRows + n.duplicateRows + n.failedRows + n.legacyRows + n.noNameRows + n.exactDuplicates === n.totalRows;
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
      <section role="alert" className={`mt-6 ${alertBox}`}>
        <p className="font-medium">匯入結果的列數對不上</p>
        <p className="mt-1">
          寫進廠商名單 {n.writtenRows} 列＋留在舊資料封存區 {n.duplicateRows + n.failedRows + n.legacyRows + n.noNameRows} 列＋去除的重複 {n.exactDuplicates} 列，
          不等於總共 {n.totalRows} 列。請不要重新匯入同一份檔案，先聯絡專案開發者核對。
        </p>
        <Link href="/" className="mt-3 inline-block text-text underline">回首頁</Link>
      </section>
    );
  }
  const nothing = n.vendorsCreated + n.vendorsUpdated === 0;
  const reasons = [
    n.duplicateRows > 0 && `有 ${n.duplicateRows} 列是疑似重複，還在等你決定`,
    n.failedRows > 0 && `有 ${n.failedRows} 列整理失敗`,
    n.noNameRows > 0 && `有 ${n.noNameRows} 列缺廠商名稱`,
    n.exactDuplicates > 0 && `有 ${n.exactDuplicates} 列跟其他列完全相同，已去除`,
    n.legacyRows > 0 && `有 ${n.legacyRows} 列舊版匯入的資料還沒處理`,
  ].filter(Boolean) as string[];

  return (
    <section className="mt-6 rounded-card border border-border bg-canvas px-5 py-5">
      {nothing ? (
        <div role="alert" className="rounded-card border border-orange-bg bg-orange-bg/50 px-3 py-2.5 text-table">
          <h2 className="text-title font-semibold text-orange-fg">沒有資料寫進廠商名單</h2>
          <ul className="mt-2 list-disc pl-5">
            {(reasons.length > 0 ? reasons : ["這次沒有可以寫入的列"]).map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      ) : (
        <h2 className="text-title font-semibold">
          匯入完成<span className={`ml-4 text-base font-normal ${muted}`}>{n.totalRows} 列{label}</span>
        </h2>
      )}

      <div className="mt-5">
        <p className="font-medium">✓ 廠商名單</p>
        <ul className="mt-1 space-y-1 pl-6">
          <li>新增 {n.vendorsCreated} 家</li>
          <li>更新 {n.vendorsUpdated} 家既有廠商</li>
          {n.noContact > 0 && (
            <li className="flex flex-wrap items-center gap-x-4">
              其中 {n.noContact} 家沒有聯絡方式
              <Link href="/workspace/vendors" className="text-text underline">去廠商名單補</Link>
            </li>
          )}
          {n.stopContact > 0 && <li>其中 {n.stopContact} 家已標記停止聯絡</li>}
        </ul>
      </div>

      {(n.duplicateRows + n.failedRows + n.legacyRows + n.noNameRows + n.exactDuplicates > 0) && (
        <div className="mt-5">
          <p className="font-medium">⏸ 舊資料封存區</p>
          <ul className="mt-1 space-y-1 pl-6">
            {n.duplicateRows > 0 && (
              <li className="flex flex-wrap items-center gap-x-4">
                疑似重複待處理：{n.duplicateGroups} 組（{n.duplicateRows} 列）
                {onHandleDuplicates && (
                  <button type="button" className="text-text underline" onClick={onHandleDuplicates}>現在處理</button>
                )}
              </li>
            )}
            {n.failedRows > 0 && (
              <li className="flex flex-wrap items-center gap-x-4">
                整理失敗：{n.failedRows} 列
                {onRewash && <button type="button" className="text-text underline" onClick={onRewash}>重新整理</button>}
              </li>
            )}
            {n.legacyRows > 0 && <li>舊版匯入、還沒處理：{n.legacyRows} 列</li>}
            {n.noNameRows > 0 && <li>缺廠商名稱，無法匯入：{n.noNameRows} 列</li>}
            {n.exactDuplicates > 0 && <li>程式自動去除完全相同的列：{n.exactDuplicates} 列</li>}
          </ul>
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/" className={buttonPrimary}>回首頁</Link>
        <Link href="/workspace/vendors" className={buttonSecondary}>看廠商名單</Link>
      </div>
    </section>
  );
}
