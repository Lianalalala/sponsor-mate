import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { homeEmptyState, importDoneCount, importDoneMessage } from "./home-empty.ts";

describe("homeEmptyState：首頁新使用者引導卡", () => {
  const vendor = { id: "V-0001" };
  const event = { status: "籌備中" };
  it("兩者皆空 → 兩張卡都顯示", () => assert.deepEqual(homeEmptyState([], []), { showImport: true, showCreateEvent: true, importAsLink: false }));
  it("只有活動空 → 只顯示建立活動", () => assert.deepEqual(homeEmptyState([vendor], []), { showImport: false, showCreateEvent: true, importAsLink: false }));
  it("只有廠商空 → 只顯示匯入舊資料", () => assert.deepEqual(homeEmptyState([], [event]), { showImport: true, showCreateEvent: false, importAsLink: false }));
  it("兩個都有資料 → 都不顯示", () => assert.deepEqual(homeEmptyState([vendor], [event]), { showImport: false, showCreateEvent: false, importAsLink: false }));
  it("已略過匯入 → 匯入卡改成一行連結，建立活動卡照常", () =>
    assert.deepEqual(homeEmptyState([], [], true), { showImport: true, showCreateEvent: true, importAsLink: true }));
  it("已略過匯入但廠商名單有資料 → 不顯示匯入", () => assert.deepEqual(homeEmptyState([vendor], [event], true).showImport, false));
  it("只有歷史活動 → 當作沒有活動", () => assert.equal(homeEmptyState([vendor], [{ status: "歷史" }]).showCreateEvent, true));
  it("讀取失敗 → 不顯示", () => assert.deepEqual(homeEmptyState(null, null, true), { showImport: false, showCreateEvent: false, importAsLink: false }));
});

describe("importDoneCount：匯入完成訊息的家數", () => {
  it("from=import 且是小的非負整數才接受", () => {
    assert.equal(importDoneCount("import", "12"), 12);
    assert.equal(importDoneCount("import", "0"), 0);
  });
  it("其他來源、負數、小數、太大、非數字、陣列都不顯示", () => {
    for (const [from, created] of [["other", "3"], [undefined, "3"], ["import", "-1"], ["import", "1.5"], ["import", "9999999"], ["import", "200000"], ["import", "abc"], ["import", ["1"]], ["import", undefined], ["import", "<b>1</b>"]]) {
      assert.equal(importDoneCount(from, created), null, `${String(from)} ${String(created)}`);
    }
  });
  it("訊息固定文字、不呼叫 AI", () => assert.equal(importDoneMessage(5), "已匯入 5 家廠商。下一步：建立活動，才能開始寫邀約信。"));
});
