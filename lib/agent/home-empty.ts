// 首頁新使用者引導（12/13 首頁空狀態入口；12/15 M6 改成輸入框下方的兩張引導卡）。純函式。
//   廠商名單是空的 → 「匯入舊資料」卡（到 /import）；社團已略過匯入 → 改成一行不顯眼的連結
//   活動紀錄是空的 → 「建立活動」卡（在首頁對話裡出建立活動卡片，不呼叫 AI）
//   兩個都有資料 → 都不顯示
// 讀不到（還沒有社團資料庫、Google 暫時連不上）就當作不知道，不顯示，不擋住對話。

export interface HomeEmptyState {
  showImport: boolean;
  showCreateEvent: boolean;
  /** 社團已略過匯入：匯入卡改成一行連結（showImport 為 true 時才有意義） */
  importAsLink: boolean;
}

export const NO_EMPTY_STATE: HomeEmptyState = { showImport: false, showCreateEvent: false, importAsLink: false };

/**
 * vendors／events 是 null 代表讀取失敗；活動只算這學期的（不含「歷史」，跟 Agent 的 list_events 一致）。
 * importSkipped：社團在匯入頁按過「沒有舊資料，略過」。
 */
export function homeEmptyState(
  vendors: readonly unknown[] | null,
  events: readonly { status: string }[] | null,
  importSkipped = false,
): HomeEmptyState {
  const showImport = vendors !== null && vendors.length === 0;
  return {
    showImport,
    showCreateEvent: events !== null && events.filter((e) => e.status !== "歷史").length === 0,
    importAsLink: showImport && importSkipped,
  };
}

/** 匯入完成導回首頁時網址上的家數（/dashboard?from=import&created=N）：只接受 0～100000 的整數，其他一律不顯示訊息 */
export function importDoneCount(from: unknown, created: unknown): number | null {
  if (from !== "import" || typeof created !== "string" || !/^\d{1,6}$/.test(created)) return null;
  const n = Number(created);
  return n <= 100_000 ? n : null;
}

/** 匯入完成的訊息（不呼叫 AI） */
export function importDoneMessage(count: number): string {
  return `已匯入 ${count} 家廠商。下一步：建立活動，才能開始寫邀約信。`;
}
