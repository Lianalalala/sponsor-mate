import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { doneLabel, progressLabel, runningLabel } from "../steps.ts";

describe("Agent 的工具步驟文字", () => {
  it("執行中：中文說明工具在做什麼", () => {
    assert.equal(runningLabel("list_vendors"), "查詢廠商名單");
    assert.equal(runningLabel("unknown_tool"), "處理中");
  });
  it("完成：只顯示工具結果的數字", () => {
    assert.equal(doneLabel("list_vendors", { total: 32, vendors: [] }), "查詢廠商名單（32 家）");
    assert.equal(doneLabel("list_members", { total: 3, members: [] }), "查詢成員名單（3 人）");
    assert.equal(doneLabel("list_events", { events: [{}, {}] }), "查詢活動紀錄（2 個）");
    assert.equal(doneLabel("list_events", { events: [], note: "x" }), "查詢活動紀錄（還沒有活動）");
    assert.equal(doneLabel("write_invitations", [{ result: "寫好了，已顯示成卡片" }, { result: "寫信失敗" }]), "擬好 1 封邀約信");
    assert.equal(doneLabel("today_send_quota", { remaining: 12 }), "查詢今天的寄信額度（還能寄 12 封）");
    assert.equal(doneLabel("list_invitations", [{ drafts: [{}, {}] }, { drafts: [{}] }]), "查詢邀約信（3 封）");
  });
  it("寫多封信的進度", () => assert.equal(progressLabel(1, 5), "擬第 2／5 封邀約信"));
});
