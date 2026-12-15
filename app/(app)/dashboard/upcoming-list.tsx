import { TIMELINE_LABEL, type TimelineItem, type TimelineKind } from "@/lib/lead-page/types";
import { todoDateLabel } from "@/lib/member-page/view";

const KIND_COLOR: Partial<Record<TimelineKind, string>> = {
  own_task: "text-green-fg",
  assigned: "text-purple-fg",
};

export default function UpcomingList({ items, today }: { items: TimelineItem[]; today: string }) {
  return (
    <section aria-labelledby="upcoming-heading" className="min-w-0 flex-[1_1_240px] rounded-card border border-border bg-canvas">
      <div className="border-b border-border px-4 py-3">
        <h2 id="upcoming-heading" className="text-body font-semibold text-text">接下來兩週</h2>
        <p className="mt-0.5 text-caption text-text-muted">到了當天會移到待處理</p>
      </div>
      {items.length === 0 && <p className="px-4 py-6 text-table text-text-muted">兩週內沒有排定的事。</p>}
      <ol className="flex flex-col divide-y divide-border">
        {items.map((item) => {
          const label = todoDateLabel(item.date, today);
          return (
            <li key={item.id} className="flex gap-3 px-4 py-2.5">
              <div className="w-11 shrink-0 text-table font-medium text-text tabular-nums">
                {label.main}
                <div className="text-caption font-normal text-text-muted">{label.sub}</div>
              </div>
              <div className="min-w-0">
                <div className="text-table font-medium text-text">{item.title}</div>
                <div className={`mt-0.5 text-caption ${KIND_COLOR[item.kind] ?? "text-text-muted"}`}>
                  {TIMELINE_LABEL[item.kind]}
                  {item.note && `・${item.note}`}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
