"use client";

import Link from "next/link";
import { useId, useRef, type ReactNode } from "react";

import { cn } from "./cn";

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  count?: number;
  href?: string;
}

/**
 * 分頁列（底線樣式）。左右鍵切換。有 href 的分頁是連結（用網址記住目前分頁）。
 * 內容區請用 <TabPanel id={...} tabsId={...}>，或頁面自己依 value 顯示。
 */
export function Tabs<T extends string>({ items, value, onChange, label, className, idPrefix }: { items: TabItem<T>[]; value: T; onChange?: (id: T) => void; label: string; className?: string; idPrefix?: string }) {
  const auto = useId();
  const prefix = idPrefix ?? auto;
  const refs = useRef<Array<HTMLElement | null>>([]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % items.length;
    if (e.key === "ArrowLeft") next = (i - 1 + items.length) % items.length;
    if (next < 0) return;
    e.preventDefault();
    refs.current[next]?.focus();
    if (!items[next].href) onChange?.(items[next].id);
  };
  return (
    <div role="tablist" aria-label={label} className={cn("flex items-center gap-4 border-b border-border", className)}>
      {items.map((t, i) => {
        const active = t.id === value;
        const cls = cn(
          "-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 text-body outline-none focus-visible:text-text focus-visible:underline",
          active ? "border-rose-strong font-medium text-text" : "border-transparent text-text-muted hover:text-text",
        );
        const inner = (
          <>
            {t.label}
            {typeof t.count === "number" && <span className="rounded-full bg-subtle px-1.5 text-caption tabular-nums text-text-muted">{t.count}</span>}
          </>
        );
        const common = {
          role: "tab" as const,
          id: `${prefix}-tab-${t.id}`,
          "aria-selected": active,
          "aria-controls": `${prefix}-panel-${t.id}`,
          tabIndex: active ? 0 : -1,
          className: cls,
          onKeyDown: (e: React.KeyboardEvent) => onKey(e, i),
        };
        return t.href ? (
          <Link key={t.id} href={t.href} ref={(el) => { refs.current[i] = el; }} {...common} onClick={() => onChange?.(t.id)}>
            {inner}
          </Link>
        ) : (
          <button key={t.id} type="button" ref={(el) => { refs.current[i] = el; }} {...common} onClick={() => onChange?.(t.id)}>
            {inner}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ id, tabsId, children, className }: { id: string; tabsId: string; children: ReactNode; className?: string }) {
  return (
    <div role="tabpanel" id={`${tabsId}-panel-${id}`} aria-labelledby={`${tabsId}-tab-${id}`} className={className}>
      {children}
    </div>
  );
}

/** 篩選用的小 chip（全部／未分配／分配給我…） */
export function FilterChips<T extends string>({ items, value, onChange, label, className }: { items: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (id: T) => void; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {items.map((c) => {
        const active = c.id === value;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(c.id)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-control border px-2.5 text-table focus-visible:outline-2 focus-visible:outline-rose",
              active ? "border-border-strong bg-subtle font-medium text-text" : "border-border bg-canvas text-text-muted hover:bg-surface hover:text-text",
            )}
          >
            {c.label}
            {typeof c.count === "number" && <span className="tabular-nums text-text-faint">{c.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
