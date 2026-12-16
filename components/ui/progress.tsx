import { cn } from "./cn";
import { IconCheck } from "./icons";

/** 進度條。value／max；label 給螢幕閱讀器。 */
export function ProgressBar({ value, max = 100, label, className, tone = "rose" }: { value: number; max?: number; label?: string; className?: string; tone?: "rose" | "green" | "orange" }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const bar = { rose: "bg-rose", green: "bg-green-dot", orange: "bg-orange-dot" }[tone];
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-subtle", className)}
    >
      <div className={cn("h-full rounded-full transition-[width] duration-300", bar)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** 堆疊進度條（例如 未分配／已分配／已寄出） */
export function StackedBar({ parts, className, label }: { parts: Array<{ value: number; className: string; label: string }>; className?: string; label?: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div role="img" aria-label={label ?? parts.map((p) => `${p.label} ${p.value}`).join("、")} className={cn("flex h-1.5 w-full overflow-hidden rounded-full bg-subtle", className)}>
      {total > 0 && parts.map((p) => <div key={p.label} className={p.className} style={{ width: `${(p.value / total) * 100}%` }} />)}
    </div>
  );
}

export interface StepItem {
  label: string;
}

/** 步驟列：完成的打勾、目前的玫瑰色、還沒到的灰色 */
export function Stepper({
  steps,
  current,
  className,
  onSelect,
}: {
  steps: StepItem[];
  current: number;
  className?: string;
  /** 已完成的步驟可以點回去時才傳（例如匯入還沒開始寫入）；回傳 false 的步驟不能點 */
  onSelect?: { canSelect: (index: number) => boolean; select: (index: number) => void };
}) {
  return (
    // 序號只畫在圓圈裡（aria-hidden、不能被選取複製）；<ol> 不加清單符號，報讀和複製時才不會變成「3. 3整理」
    <ol className={cn("flex list-none flex-wrap items-center gap-x-2 gap-y-1 text-table", className)}>
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        const clickable = done && onSelect?.canSelect(i);
        const inner = (
          <>
            <span
              aria-hidden="true"
              className={cn(
                "flex size-5 shrink-0 select-none items-center justify-center rounded-full text-caption font-semibold tabular-nums",
                done && "bg-green-bg text-green-fg",
                active && "bg-rose-strong text-canvas",
                !done && !active && "border border-border-strong text-text-faint",
              )}
            >
              {done ? <IconCheck size={12} /> : i + 1}
            </span>
            <span className={cn(active ? "font-medium text-text" : done ? "text-text-muted" : "text-text-faint", clickable && "underline-offset-2 group-hover:text-text group-hover:underline")}>
              {s.label}
              {done && <span className="sr-only">（已完成）</span>}
            </span>
          </>
        );
        return (
          <li key={s.label} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
            {clickable ? (
              <button type="button" className="group flex items-center gap-2 rounded-control focus-visible:outline-2 focus-visible:outline-rose" onClick={() => onSelect!.select(i)} aria-label={`回到「${s.label}」`}>
                {inner}
              </button>
            ) : inner}
            {i < steps.length - 1 && <span aria-hidden="true" className="mx-1 h-px w-6 bg-border-strong" />}
          </li>
        );
      })}
    </ol>
  );
}

/** 直式的步驟清單（等待頁：整理 → 檢查重複 → 寫入 → 封存） */
export function StepList({ steps, current, className }: { steps: StepItem[]; current: number; className?: string }) {
  return (
    <ol className={cn("flex flex-col gap-2 text-body", className)}>
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={s.label} className="flex items-center gap-2.5" aria-current={active ? "step" : undefined}>
            <span className={cn("flex size-5 items-center justify-center rounded-full", done ? "bg-green-bg text-green-fg" : active ? "bg-rose-soft text-rose-strong" : "bg-subtle text-text-faint")}>
              {done ? <IconCheck size={12} /> : <span className={cn("size-1.5 rounded-full", active ? "animate-pulse bg-rose" : "bg-text-faint")} />}
            </span>
            <span className={cn(done ? "text-text-muted" : active ? "font-medium text-text" : "text-text-faint")}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
