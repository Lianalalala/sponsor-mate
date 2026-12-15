"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "./cn";

export type MenuItem =
  | { kind?: "item"; label: string; icon?: ReactNode; onSelect?: () => void; href?: string; danger?: boolean; disabled?: boolean; hint?: ReactNode }
  | { kind: "separator" }
  | { kind: "label"; label: string };

/**
 * 下拉選單：按鈕 aria-haspopup，選單 role="menu"；上下鍵移動、Enter 選取、Esc 關閉、點外面關閉。
 * trigger 是 render prop，拿到要放在按鈕上的屬性。
 */
export function DropdownMenu({
  trigger,
  items,
  align = "start",
  side = "bottom",
  className,
  menuClassName,
}: {
  trigger: (props: { "aria-haspopup": "menu"; "aria-expanded": boolean; "aria-controls": string; onClick: () => void; onKeyDown: (e: React.KeyboardEvent) => void }) => ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  side?: "bottom" | "top";
  className?: string;
  menuClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const focusItem = useCallback((index: number) => {
    const els = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
    if (!els || els.length === 0) return;
    els[(index + els.length) % els.length].focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    requestAnimationFrame(() => focusItem(0));
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, focusItem]);

  const close = () => {
    setOpen(false);
    root.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const els = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); focusItem(i + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focusItem(i - 1); }
    else if (e.key === "Home") { e.preventDefault(); focusItem(0); }
    else if (e.key === "End") { e.preventDefault(); focusItem(-1); }
    else if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); close(); }
  };

  return (
    <div ref={root} className={cn("relative inline-flex", className)}>
      {trigger({
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": id,
        onClick: () => setOpen((v) => !v),
        onKeyDown: (e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); }
        },
      })}
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          onKeyDown={onMenuKey}
          className={cn(
            "absolute z-50 min-w-48 rounded-card border border-border bg-canvas p-1 text-body shadow-popover",
            align === "end" ? "right-0" : "left-0",
            side === "bottom" ? "top-full mt-1" : "bottom-full mb-1",
            menuClassName,
          )}
        >
          {items.map((item, i) => {
            if (item.kind === "separator") return <div key={i} role="separator" className="my-1 h-px bg-border" />;
            if (item.kind === "label") return <p key={i} className="px-2 pt-1.5 pb-1 text-caption text-text-faint">{item.label}</p>;
            const cls = cn(
              "flex h-8 w-full cursor-pointer items-center gap-2 rounded-control px-2 text-left outline-none",
              "hover:bg-hover focus:bg-hover",
              item.danger ? "text-red-fg" : "text-text",
              item.disabled && "pointer-events-none opacity-50",
            );
            const content = (
              <>
                {item.icon && <span className={item.danger ? "text-red-fg" : "text-text-muted"}>{item.icon}</span>}
                <span className="flex-1 truncate">{item.label}</span>
                {item.hint && <span className="text-caption text-text-faint">{item.hint}</span>}
              </>
            );
            if (item.href) {
              return (
                <Link key={i} href={item.href} role="menuitem" tabIndex={-1} aria-disabled={item.disabled || undefined} className={cls} onClick={() => setOpen(false)}>
                  {content}
                </Link>
              );
            }
            return (
              <button
                key={i}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-disabled={item.disabled || undefined}
                className={cls}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
