"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { cn } from "@/components/ui/cn";
import { IconArrowRight, IconSearch, IconSparkle } from "@/components/ui/icons";
import { Kbd } from "@/components/ui/kbd";
import { startRouteProgress } from "@/components/ui/route-progress";
import { askAgentHref, filterPaletteItems, pageItems, type PaletteItem } from "@/lib/command/palette";
import type { MemberRole } from "@/lib/members";

/**
 * ⌘K 指令面板（M12，P2）。M13 掛在側邊欄（components/app-sidebar.tsx），「搜尋或問 Agent」按鈕也會打開它。
 *
 * 用法：
 *   <CommandPalette role={user.role} records={[{ id, label: "示範咖啡", href: "/workspace/vendors?…", group: "廠商" }]} />
 *
 * Props：
 * - role：決定列出哪些頁面（lib/command/palette.ts 的 pageItems）。
 * - records：選填，要一起搜尋的廠商、活動（伺服器端先查好傳進來；不傳就只搜頁面）。
 * - canAskAgent：選填，最上面是否顯示「問 Agent：〈文字〉」；預設只有公關長（首頁 Agent 目前只給公關長）。
 * - open／onOpenChange：選填，要從外面控制開關時用（例如側邊欄的「搜尋或問 Agent」按鈕）。
 * - listenShortcut：預設 true，自己監聽 ⌘K／Ctrl+K。
 * *
 * 「問 Agent」按 Enter 會帶到 /dashboard?ask=<文字>，首頁要讀 ask 參數放進輸入框送出（B 線）。
 * 只是導覽；每一頁伺服器端仍會檢查權限。
 */
export interface CommandPaletteProps {
  role: MemberRole;
  records?: PaletteItem[];
  canAskAgent?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  listenShortcut?: boolean;
}

type Row = { kind: "ask"; href: string; text: string } | { kind: "item"; item: PaletteItem };

export function CommandPalette({ role, records = [], canAskAgent, open: openProp, onOpenChange, listenShortcut = true }: CommandPaletteProps) {
  const router = useRouter();
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = useCallback(
    (next: boolean) => {
      if (openProp === undefined) setOpenState(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const askable = canAskAgent ?? role === "pr_lead";

  useEffect(() => {
    if (!listenShortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listenShortcut, open, setOpen]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => input.current?.focus());
    }
    if (!open && d.open) d.close();
  }, [open]);

  const rows = useMemo<Row[]>(() => {
    const items = filterPaletteItems([...pageItems(role), ...records], query);
    const ask = askable ? askAgentHref(query) : null;
    return [...(ask ? [{ kind: "ask" as const, href: ask, text: query.trim() }] : []), ...items.map((item) => ({ kind: "item" as const, item }))];
  }, [role, records, query, askable]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    setOpen(false);
    const href = row.kind === "ask" ? row.href : row.item.href;
    startRouteProgress();
    startTransition(() => router.push(href));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (rows.length ? (i + 1) % rows.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (rows.length ? (i - 1 + rows.length) % rows.length : 0));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      run(rows[Math.min(active, rows.length - 1)]);
    }
  };

  let lastGroup = "";
  return (
    <dialog
      ref={dialog}
      aria-label="搜尋或問 Agent"
      className="mx-auto mt-[12vh] w-[min(92vw,560px)] rounded-card border-0 bg-canvas p-0 text-text shadow-dialog"
      onCancel={(e) => {
        e.preventDefault();
        setOpen(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      {open && (
        <div onKeyDown={onKeyDown}>
          <div className="flex h-11 items-center gap-2 border-b border-border px-3">
            <IconSearch className="text-text-faint" />
            <input
              ref={input}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder={askable ? "搜尋頁面、廠商、活動，或直接問 Agent" : "搜尋頁面、廠商、活動"}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={rows.length ? `${listId}-${Math.min(active, rows.length - 1)}` : undefined}
              aria-autocomplete="list"
              className="h-full min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-text-faint"
            />
            <Kbd>Esc</Kbd>
          </div>
          <ul id={listId} role="listbox" aria-label="結果" className="max-h-80 overflow-y-auto p-1">
            {rows.length === 0 && <li className="px-3 py-6 text-center text-table text-text-muted">找不到符合的項目</li>}
            {rows.map((row, i) => {
              const selected = i === Math.min(active, rows.length - 1);
              const group = row.kind === "ask" ? "" : row.item.group;
              const header = group && group !== lastGroup ? group : "";
              lastGroup = group || lastGroup;
              return (
                <li key={row.kind === "ask" ? "ask" : row.item.id} role="presentation">
                  {header && <p className="px-2 pt-2 pb-1 text-caption text-text-faint">{header}</p>}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={selected}
                    onMouseMove={() => setActive(i)}
                    onClick={() => run(row)}
                    className={cn("flex h-8 cursor-pointer items-center gap-2 rounded-control px-2 text-body", selected ? "bg-hover text-text" : "text-text")}
                  >
                    {row.kind === "ask" ? (
                      <>
                        <IconSparkle className="text-rose-strong" />
                        <span className="min-w-0 flex-1 truncate">
                          問 Agent：<span className="font-medium">{row.text}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <IconArrowRight className="text-text-faint" size={14} />
                        <span className="min-w-0 flex-1 truncate">{row.item.label}</span>
                      </>
                    )}
                    {selected && <Kbd>↵</Kbd>}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </dialog>
  );
}
