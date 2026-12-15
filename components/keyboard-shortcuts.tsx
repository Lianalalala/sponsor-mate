"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState } from "react";

import { Dialog } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { startRouteProgress } from "@/components/ui/route-progress";
import { nextShortcut, SHORTCUT_LIST, type ShortcutState } from "@/lib/command/palette";
import type { MemberRole } from "@/lib/members";

/**
 * 鍵盤快捷鍵（M12，P2）：G 然後 H／T／V 跳首頁／待辦／廠商；? 顯示快捷鍵列表。
 * 掛在側邊欄（components/app-sidebar.tsx，M13）。
 *
 * Props：role（兩種角色都到首頁／待辦／廠商；M8 之後組員也用首頁）。
 * 焦點在輸入框、文字區、可編輯區時不攔截；有按 ⌘／Ctrl／Alt 時不攔截（⌘K 交給 CommandPalette）。
 * 規則在 lib/command/palette.ts 的 nextShortcut（有測試）。
 */
export function KeyboardShortcuts({ role }: { role: MemberRole }) {
  const router = useRouter();
  const state = useRef<ShortcutState>({ pendingSince: null });
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
      const result = nextShortcut(state.current, {
        key: e.key,
        now: Date.now(),
        typing: typing || e.isComposing,
        modified: e.metaKey || e.ctrlKey || e.altKey,
        role,
      });
      state.current = result.state;
      if (!result.action) return;
      e.preventDefault();
      if (result.action.kind === "help") setHelp(true);
      else {
        const href = result.action.href;
        startRouteProgress();
        startTransition(() => router.push(href));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [role, router]);

  return (
    <Dialog open={help} onClose={() => setHelp(false)} title="鍵盤快捷鍵">
      <ul className="flex flex-col">
        {SHORTCUT_LIST.map((s) => (
          <li key={s.label} className="flex h-9 items-center justify-between border-b border-border text-body last:border-b-0">
            <span className="text-text">{s.label}</span>
            <span className="flex items-center gap-1">
              {s.keys.map((k, i) => (
                <span key={k} className="flex items-center gap-1">
                  {i > 0 && s.keys[0] === "G" && <span className="text-caption text-text-faint">然後</span>}
                  <Kbd>{k}</Kbd>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
