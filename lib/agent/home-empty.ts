// 首頁空狀態（12/13，Tracker「第一次登入引導」）：廠商名單或活動紀錄是空的時，首頁顯示入口。純函式。
//   廠商名單是空的 → 「匯入資料」（到 /import）
//   活動紀錄是空的 → 「建立活動」（在首頁對話裡出建立活動卡片）
//   兩個都有資料 → 都不顯示
// 讀不到（還沒有社團資料庫、Google 暫時連不上）就當作不知道，不顯示，不擋住對話。

export interface HomeEmptyState {
  showImport: boolean;
  showCreateEvent: boolean;
}

export const NO_EMPTY_STATE: HomeEmptyState = { showImport: false, showCreateEvent: false };

/** vendors／events 是 null 代表讀取失敗；活動只算這學期的（不含「歷史」，跟 Agent 的 list_events 一致） */
export function homeEmptyState(vendors: readonly unknown[] | null, events: readonly { status: string }[] | null): HomeEmptyState {
  return {
    showImport: vendors !== null && vendors.length === 0,
    showCreateEvent: events !== null && events.filter((e) => e.status !== "歷史").length === 0,
  };
}
