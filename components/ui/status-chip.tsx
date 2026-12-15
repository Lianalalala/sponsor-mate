import type { ReactNode } from "react";

import { cn } from "./cn";

// 狀態標籤：小圓點＋淡底色。整個 App 同一個狀態永遠同一個顏色——
// 新增狀態請加進 STATUS，不要在頁面上自己挑顏色。

export type Tone = "gray" | "blue" | "yellow" | "purple" | "green" | "orange" | "red" | "rose";

const TONE: Record<Tone, { chip: string; dot: string }> = {
  gray: { chip: "bg-gray-bg text-gray-fg", dot: "bg-gray-dot" },
  blue: { chip: "bg-blue-bg text-blue-fg", dot: "bg-blue-dot" },
  yellow: { chip: "bg-yellow-bg text-yellow-fg", dot: "bg-yellow-dot" },
  purple: { chip: "bg-purple-bg text-purple-fg", dot: "bg-purple-dot" },
  green: { chip: "bg-green-bg text-green-fg", dot: "bg-green-dot" },
  orange: { chip: "bg-orange-bg text-orange-fg", dot: "bg-orange-dot" },
  red: { chip: "bg-red-bg text-red-fg", dot: "bg-red-dot" },
  rose: { chip: "bg-rose-subtle text-rose-strong", dot: "bg-rose" },
};

/** 全 App 共用的狀態 → 顏色與中文。 */
export const STATUS = {
  unassigned: { label: "未分配", tone: "gray" },
  assigned: { label: "已分配", tone: "blue" },
  draft: { label: "草稿待確認", tone: "yellow" },
  in_review: { label: "已送審", tone: "purple" },
  rejected: { label: "已退回", tone: "red" },
  approved: { label: "已核准", tone: "blue" },
  sending: { label: "寄送中", tone: "blue" },
  sent: { label: "已寄出", tone: "green" },
  unknown: { label: "寄送結果待確認", tone: "orange" },
  failed: { label: "寄送失敗", tone: "red" },
  do_not_contact: { label: "停止聯絡", tone: "red" },
  // 匯入批次
  import_done: { label: "完成", tone: "green" },
  import_review: { label: "待核對", tone: "orange" },
  import_released: { label: "已解除", tone: "gray" },
  import_running: { label: "整理中", tone: "blue" },
  // 活動
  event_active: { label: "進行中", tone: "green" },
  event_planning: { label: "籌備中", tone: "blue" },
  event_closed: { label: "已結束", tone: "gray" },
} as const satisfies Record<string, { label: string; tone: Tone }>;

export type StatusKey = keyof typeof STATUS;

export function StatusChip({ status, label, className }: { status: StatusKey; label?: string; className?: string }) {
  const s = STATUS[status];
  return <Badge tone={s.tone} dot className={className}>{label ?? s.label}</Badge>;
}

export function Badge({ tone = "gray", dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  const t = TONE[tone];
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center gap-1.5 rounded-[4px] px-1.5 text-caption font-medium whitespace-nowrap", t.chip, className)}>
      {dot && <span aria-hidden="true" className={cn("size-1.5 rounded-full", t.dot)} />}
      {children}
    </span>
  );
}

/** 側邊欄等處的數字徽章 */
export function CountBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={cn("inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-subtle px-1.5 text-caption font-medium tabular-nums text-text-muted", className)}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
