// ⌘K 指令面板與鍵盤快捷鍵的純邏輯（M12，P2）。畫面在 components/command-palette.tsx、components/keyboard-shortcuts.tsx。
// 這裡只決定「有哪些項目、怎麼篩、按了哪個鍵要去哪」，方便測試；不碰 DOM。

import type { MemberRole } from "../members.ts";

export interface PaletteItem {
  id: string;
  label: string;
  /** 要去的網址 */
  href: string;
  /** 分組標題：頁面、活動、廠商… */
  group: string;
  /** 額外的搜尋關鍵字（不顯示） */
  keywords?: string[];
}

const LEAD_PAGES: Array<[string, string, string[]]> = [
  ["首頁", "/dashboard", ["agent", "home"]],
  ["待辦", "/tasks", ["todo"]],
  ["邀約信", "/mail", ["mail", "信"]],
  ["活動", "/activities", ["event"]],
  ["廠商", "/workspace/vendors", ["vendor", "廠商名單"]],
  ["往來紀錄", "/workspace/records", ["record"]],
  ["匯入舊資料", "/import", ["import", "excel", "csv"]],
  ["成員與權限", "/members", ["member", "組員"]],
  ["設定", "/settings", ["settings"]],
];
const MEMBER_PAGES: Array<[string, string, string[]]> = [
  // M8 之後組員也用首頁 Agent；/work 已轉到 /tasks（M13 整合時更新）
  ["首頁", "/dashboard", ["agent", "home"]],
  ["待辦", "/tasks", ["todo"]],
  ["廠商", "/workspace/vendors", ["vendor", "廠商名單"]],
  ["往來紀錄", "/workspace/records", ["record"]],
  ["設定", "/settings", ["settings"]],
];

/** 依角色列出可以去的頁面（只是導覽；每一頁伺服器端仍會檢查權限） */
export function pageItems(role: MemberRole): PaletteItem[] {
  return (role === "pr_lead" ? LEAD_PAGES : MEMBER_PAGES).map(([label, href, keywords]) => ({ id: `page:${href}`, label, href, group: "頁面", keywords }));
}

/** 不分大小寫、忽略前後空白；每個空白分開的字都要出現在名稱或關鍵字裡 */
export function filterPaletteItems(items: PaletteItem[], query: string): PaletteItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const hay = [item.label, ...(item.keywords ?? [])].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** 「問 Agent：〈文字〉」要帶去的網址；空白不產生 */
export function askAgentHref(text: string): string | null {
  const q = text.trim();
  if (!q) return null;
  return `/dashboard?ask=${encodeURIComponent(q.slice(0, 500))}`;
}

// ───────────────────────── 鍵盤快捷鍵 ─────────────────────────

export const SHORTCUT_TIMEOUT_MS = 1200;

export interface ShortcutState {
  /** 按下 G 的時間；沒有在等第二個鍵時是 null */
  pendingSince: number | null;
}

export type ShortcutResult = { state: ShortcutState; action: { kind: "go"; href: string } | { kind: "help" } | null };

/** G 之後的第二個鍵 → 要去的頁面 */
export function goTargets(role: MemberRole): Record<string, string> {
  return role === "pr_lead"
    ? { h: "/dashboard", t: "/tasks", v: "/workspace/vendors" }
    : { h: "/dashboard", t: "/tasks", v: "/workspace/vendors" };
}

export const SHORTCUT_LIST: Array<{ keys: string[]; label: string }> = [
  { keys: ["⌘", "K"], label: "搜尋或問 Agent" },
  { keys: ["G", "H"], label: "回首頁" },
  { keys: ["G", "T"], label: "前往待辦" },
  { keys: ["G", "V"], label: "前往廠商" },
  { keys: ["?"], label: "顯示快捷鍵" },
];

/**
 * 快捷鍵狀態機。key 是 KeyboardEvent.key；typing＝焦點在輸入框（不攔截）；modified＝有按 ⌘／Ctrl／Alt。
 */
export function nextShortcut(state: ShortcutState, input: { key: string; now: number; typing: boolean; modified: boolean; role: MemberRole }): ShortcutResult {
  const idle: ShortcutState = { pendingSince: null };
  if (input.typing || input.modified) return { state: idle, action: null };
  const key = input.key.toLowerCase();
  const waiting = state.pendingSince !== null && input.now - state.pendingSince <= SHORTCUT_TIMEOUT_MS;
  if (waiting) {
    const href = goTargets(input.role)[key];
    if (href) return { state: idle, action: { kind: "go", href } };
  }
  if (key === "g") return { state: { pendingSince: input.now }, action: null };
  if (input.key === "?") return { state: idle, action: { kind: "help" } };
  return { state: idle, action: null };
}
