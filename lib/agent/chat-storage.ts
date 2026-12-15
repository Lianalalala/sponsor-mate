// 首頁對話存在 sessionStorage（M6 P1）：只在這個瀏覽器分頁，關掉就清掉；不存資料庫（D-038）。
// 只存文字、連結、步驟與信件卡片的 ID；確認卡（分配、新增／修改廠商、建立活動）不還原，避免按到過期的卡片。
// 信件卡片還原時重新向伺服器讀（卡片狀態以伺服器為準）。讀寫都包 try/catch（隱私模式等情況不能壞）。

const MAX_TURNS = 40;
const MAX_BYTES = 200_000;

interface StoredTurn {
  role: "user" | "assistant";
  content: string;
  note?: string;
  links?: { label: string; href: string }[];
  steps?: { id: string; state: "running" | "done" | "error"; label: string }[];
  draftIds?: string[];
}

/** 要存的內容（純函式，方便測試） */
export function toStored(turns: readonly Record<string, unknown>[]): StoredTurn[] {
  return turns.slice(-MAX_TURNS).map((t) => {
    const drafts = Array.isArray(t.drafts) ? (t.drafts as { id: string }[]).map((d) => d.id) : [];
    const kept = Array.isArray(t.draftIds) ? (t.draftIds as string[]) : [];
    const out: StoredTurn = { role: t.role === "user" ? "user" : "assistant", content: String(t.content ?? "") };
    if (typeof t.note === "string") out.note = t.note;
    if (Array.isArray(t.links)) out.links = t.links as StoredTurn["links"];
    if (Array.isArray(t.steps)) out.steps = (t.steps as NonNullable<StoredTurn["steps"]>).map((s) => ({ ...s, state: s.state === "running" ? "error" : s.state }));
    if (drafts.length || kept.length) out.draftIds = [...new Set([...kept, ...drafts])];
    return out;
  });
}

export function saveTurns(key: string, turns: readonly object[]): void {
  try {
    if (turns.length === 0) return window.sessionStorage.removeItem(key);
    const value = JSON.stringify(toStored(turns as Record<string, unknown>[]));
    if (value.length <= MAX_BYTES) window.sessionStorage.setItem(key, value);
  } catch {
    // 存不了就算了（不影響對話）
  }
}

export function restoreTurns<T>(key: string): T[] {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed.filter((t) => t && (t.role === "user" || t.role === "assistant") && typeof t.content === "string") as T[]) : [];
  } catch {
    return [];
  }
}
