import { TIMELINE_LABEL, type TimelineItem, type TimelineKind } from "@/lib/lead-page/types";
import { todoDateLabel } from "@/lib/member-page/view";

const KIND_COLOR: Partial<Record<TimelineKind, string>> = {
  own_task: "text-[#1E6B3A]",
  assigned: "text-[#4B3AA8]",
};

export default function UpcomingList({ items, today }: { items: TimelineItem[]; today: string }) {
  return (
    <section aria-labelledby="upcoming-heading" className="min-w-0 flex-[1_1_240px] rounded-xl border border-[#E3E6EA] bg-white p-5">
      <h2 id="upcoming-heading" className="text-lg font-bold">接下來兩週</h2>
      <p className="mt-0.5 mb-3 text-xs text-[#5B6470]">到了當天會移到待處理</p>
      {items.length === 0 && <p className="text-[#5B6470]">兩週內沒有排定的事。</p>}
      <ol className="flex flex-col">
        {items.map((item) => {
          const label = todoDateLabel(item.date, today);
          return (
            <li key={item.id} className="flex gap-3 border-t border-[#F0F1F3] py-2.5">
              <div className="w-11 shrink-0 font-semibold">
                {label.main}
                <div className="text-xs font-normal text-[#5B6470]">{label.sub}</div>
              </div>
              <div className="min-w-0">
                <div className="font-medium">{item.title}</div>
                <div className={`mt-0.5 text-xs ${KIND_COLOR[item.kind] ?? "text-[#5B6470]"}`}>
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
