"use client";

import Link from "next/link";

import { PENDING_LABEL, type PendingKind } from "@/lib/lead-page/types";
import type { PendingRow } from "@/lib/lead-page/view";

const KIND_STYLE: Record<PendingKind, string> = {
  unknown: "bg-[#FCEBE6] text-[#9A3412]",
  review: "bg-rose-soft text-rose-strong",
  proposal: "bg-[#EEEAFB] text-[#4B3AA8]",
  suggestion: "bg-[#F7EDE2] text-ink",
  own_task: "bg-[#E7F5EC] text-[#1E6B3A]",
};

const PRIMARY = "min-h-10 min-w-24 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover";
const SOFT = "inline-flex min-h-10 min-w-24 items-center justify-center rounded-lg border border-[#E8C3C8] bg-rose-soft px-3.5 font-medium text-rose-strong hover:border-rose-strong";
const OUTLINE = "min-h-10 min-w-24 rounded-lg border border-line-strong bg-white px-3.5 font-semibold hover:border-rose-strong";

export default function PendingList({
  rows,
  onOpenCard,
  onComplete,
  onNewTask,
}: {
  rows: PendingRow[];
  /** 審核、結果不明、新廠商：在右邊小幫手開卡片 */
  onOpenCard: (row: PendingRow) => void;
  /** 我建的任務：標記完成 */
  onComplete: (row: PendingRow) => void;
  onNewTask: () => void;
}) {
  return (
    <section aria-labelledby="pending-heading" className="min-w-0 flex-[999_1_420px] rounded-xl border border-line bg-white px-4 py-5 sm:px-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="pending-heading" className="text-lg font-bold">待處理</h2>
          <p className="mt-0.5 text-xs text-ink-muted">依緊急度排序（暫定）</p>
        </div>
        <button type="button" onClick={onNewTask} className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium hover:border-rose-strong">
          ＋ 新增任務
        </button>
      </div>

      {rows.length === 0 && <p className="border-t border-[#F7EDE2] py-6 text-center text-ink-muted">目前沒有待處理的事。</p>}

      <ol className="flex flex-col">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 border-t border-[#F7EDE2] py-3">
            <div className="min-w-[220px] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${KIND_STYLE[row.kind]}`}>{PENDING_LABEL[row.kind]}</span>
                <span className="font-semibold">{row.title}</span>
              </div>
              <div className={`mt-1 ${row.urgentDetail ? "text-[#B4361F]" : "text-ink-muted"}`}>{row.detail}</div>
            </div>
            {row.action.type === "card" && (
              <button type="button" onClick={() => onOpenCard(row)} className={PRIMARY}>{row.action.label}</button>
            )}
            {row.action.type === "link" && (
              <Link href={row.action.href} className={SOFT}>{row.action.label}</Link>
            )}
            {row.action.type === "complete" && (
              <button type="button" onClick={() => onComplete(row)} className={OUTLINE}>{row.action.label}</button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
