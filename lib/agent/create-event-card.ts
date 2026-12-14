// 首頁 Agent 的「建立活動」卡片（12/13）：什麼時候要出卡片，由程式依工具結果判斷，不交給 AI（D-039）。
// 卡片只是讓公關長上傳企劃書、按「建立活動」；寫入由卡片按鈕呼叫 /api/events，Agent 沒有建立活動的工具。
// 純函式，不連試算表。

export type CreateEventReason = "no_events" | "requested";

export interface CreateEventCard {
  /** no_events：列活動的工具回傳 0 筆；requested：使用者直接說要建立活動 */
  reason: CreateEventReason;
}

/**
 * no_events 只有在活動真的是 0 筆時才出卡片（Agent 沒查、或查到有活動，都不能說沒有活動）；
 * requested 不管有沒有活動都出。
 */
export function createEventCardFor(reason: CreateEventReason, events: readonly unknown[]): CreateEventCard | null {
  if (reason === "no_events") return events.length === 0 ? { reason } : null;
  return { reason };
}

/** 卡片建立成功後，前端自動送給 Agent 的接續訊息（對話不存資料庫，原本的要求放在前端，D-038） */
export function resumeMessage(created: { id: string; name: string }, originalRequest: string): string {
  const request = originalRequest.trim();
  return [
    `我剛在卡片上建立好活動「${created.name}」（${created.id}）。`,
    request ? `請接著完成我剛才的要求：${request}` : "請告訴我活動已建立，並建議下一步。",
  ].join("\n");
}
