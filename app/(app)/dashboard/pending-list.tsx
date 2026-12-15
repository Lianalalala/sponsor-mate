"use client";

import { Badge, Button, ButtonLink, IconPlus, type Tone } from "@/components/ui";
import { PENDING_LABEL, type PendingKind } from "@/lib/lead-page/types";
import type { PendingRow } from "@/lib/lead-page/view";

const KIND_TONE: Record<PendingKind, Tone> = {
  unknown: "orange",
  review: "purple",
  proposal: "blue",
  suggestion: "gray",
  own_task: "green",
};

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
    <section aria-labelledby="pending-heading" className="min-w-0 flex-[999_1_420px] rounded-card border border-border bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 id="pending-heading" className="text-body font-semibold text-text">待處理</h2>
          <p className="mt-0.5 text-caption text-text-muted">依緊急度排序</p>
        </div>
        <Button variant="secondary" size="sm" icon={<IconPlus size={12} />} onClick={onNewTask}>
          新增任務
        </Button>
      </div>

      {rows.length === 0 && <p className="px-4 py-6 text-center text-table text-text-muted">目前沒有待處理的事。</p>}

      <ol className="flex flex-col divide-y divide-border">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <div className="min-w-[220px] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={KIND_TONE[row.kind]}>{PENDING_LABEL[row.kind]}</Badge>
                <span className="text-body font-medium text-text">{row.title}</span>
              </div>
              <div className={`mt-0.5 text-table ${row.urgentDetail ? "text-red-fg" : "text-text-muted"}`}>{row.detail}</div>
            </div>
            {row.action.type === "card" && (
              <Button variant="primary" size="sm" onClick={() => onOpenCard(row)}>{row.action.label}</Button>
            )}
            {row.action.type === "link" && (
              <ButtonLink href={row.action.href} variant="secondary" size="sm">{row.action.label}</ButtonLink>
            )}
            {row.action.type === "complete" && (
              <Button variant="secondary" size="sm" onClick={() => onComplete(row)}>{row.action.label}</Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
