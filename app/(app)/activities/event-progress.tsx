import { StackedBar } from "@/components/ui";
import type { EventProgress } from "@/lib/event-progress/aggregate";

// 活動列底下的招商進度條（M12）：未分配（灰）／已分配（藍）／已寄出（綠），顏色跟全 App 的狀態標籤一致。
// 這個活動沒有任何資料時不顯示。

const PARTS = [
  { key: "unassigned", label: "未分配", bar: "bg-gray-dot" },
  { key: "assigned", label: "已分配", bar: "bg-blue-dot" },
  { key: "sent", label: "已寄出", bar: "bg-green-dot" },
] as const;

export function EventProgressBar({ progress }: { progress: EventProgress | undefined }) {
  if (!progress || progress.total === 0) return null;
  return (
    <div className="mt-1.5 flex max-w-md items-center gap-3">
      <StackedBar
        className="flex-1"
        label={`招商進度：${PARTS.map((p) => `${p.label} ${progress[p.key]} 家`).join("、")}`}
        parts={PARTS.map((p) => ({ value: progress[p.key], className: p.bar, label: p.label }))}
      />
      <span className="flex shrink-0 items-center gap-2 text-caption text-text-muted tabular-nums" aria-hidden="true">
        {PARTS.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1">
            <span className={`size-1.5 rounded-full ${p.bar}`} />
            {p.label} {progress[p.key]}
          </span>
        ))}
      </span>
    </div>
  );
}
