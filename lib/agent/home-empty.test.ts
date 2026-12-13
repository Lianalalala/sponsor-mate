import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { homeEmptyState } from "./home-empty.ts";

describe("homeEmptyState：首頁空狀態入口", () => {
  const vendor = { id: "V-0001" };
  const event = { status: "籌備中" };
  it("廠商名單空 → 顯示匯入資料", () => assert.deepEqual(homeEmptyState([], [event]), { showImport: true, showCreateEvent: false }));
  it("活動紀錄空 → 顯示建立活動", () => assert.deepEqual(homeEmptyState([vendor], []), { showImport: false, showCreateEvent: true }));
  it("兩個都空 → 兩個都顯示", () => assert.deepEqual(homeEmptyState([], []), { showImport: true, showCreateEvent: true }));
  it("兩個都有資料 → 都不顯示", () => assert.deepEqual(homeEmptyState([vendor], [event]), { showImport: false, showCreateEvent: false }));
  it("只有歷史活動 → 當作沒有活動", () => assert.equal(homeEmptyState([vendor], [{ status: "歷史" }]).showCreateEvent, true));
  it("讀取失敗 → 不顯示", () => assert.deepEqual(homeEmptyState(null, null), { showImport: false, showCreateEvent: false }));
});
