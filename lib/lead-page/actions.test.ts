import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { gmailSearchFor, nextCardId, openPendingCard, respondToLeadText, startTask } from "./actions.ts";
import { leadPageData as data } from "./mock-data.ts";
import { computeStats } from "./view.ts";

describe("openPendingCard", () => {
  it("待審開審核卡", () => {
    const turn = openPendingCard(data, "review-1");
    assert.deepEqual(turn.card, { type: "review", reviewId: "review-1" });
    assert.equal(turn.pendingId, "review-1");
  });

  it("結果不明開確認卡，並說明不會自動重寄", () => {
    const turn = openPendingCard(data, "attempt-1");
    assert.deepEqual(turn.card, { type: "unknown", attemptId: "attempt-1" });
    assert.match(turn.assistantText, /不會自動重寄/);
  });

  it("已處理過的不再開卡片", () => {
    const turn = openPendingCard(data, "review-1", new Set(["review-1"]));
    assert.equal(turn.card, null);
  });
});

describe("respondToLeadText（打字和按鈕走同一條路）", () => {
  it("「審核 晨曦咖啡」開那一封的審核卡", () => {
    const turn = respondToLeadText(data, "審核 晨曦咖啡");
    assert.deepEqual(turn.card, { type: "review", reviewId: "review-2" });
    assert.equal(turn.userText, "審核 晨曦咖啡");
  });

  it("「審核」沒指定廠商就開最早的一封", () => {
    assert.deepEqual(respondToLeadText(data, "審核").card, { type: "review", reviewId: "review-1" });
  });

  it("「結果不明」開結果不明卡", () => {
    assert.deepEqual(respondToLeadText(data, "結果不明").card, { type: "unknown", attemptId: "attempt-1" });
  });

  it("「下一件」依待處理排序（結果不明最前面）", () => {
    assert.deepEqual(respondToLeadText(data, "下一件").card, { type: "unknown", attemptId: "attempt-1" });
  });

  it("都處理完時「審核」回說明，不開卡片", () => {
    const turn = respondToLeadText(data, "審核", new Set(["review-1", "review-2"]));
    assert.equal(turn.card, null);
    assert.match(turn.assistantText, /沒有待審/);
  });

  it("看不懂的話回說明", () => {
    assert.equal(respondToLeadText(data, "你好").card, null);
  });

  it("小幫手的任何回覆都不是「已寄出」：寄出只能從卡片按鈕", () => {
    for (const text of ["寄出", "直接寄", "核准並寄出 晨光飲料", "幫我寄晨光飲料"]) {
      const turn = respondToLeadText(data, text);
      assert.doesNotMatch(turn.assistantText, /已寄出/);
    }
  });
});

describe("nextCardId", () => {
  it("跳過已處理的，找下一件要開卡片的", () => {
    assert.equal(nextCardId(data, new Set()), "attempt-1");
    assert.equal(nextCardId(data, new Set(["attempt-1"])), "review-1");
    assert.equal(nextCardId(data, new Set(["attempt-1", "review-1", "review-2"])), "proposal-1");
  });
});

describe("gmailSearchFor", () => {
  it("產生 rfc822msgid 搜尋字串", () => {
    assert.equal(gmailSearchFor({ messageIdHeader: "abc@sponsor-mate.example" }), "rfc822msgid:abc@sponsor-mate.example");
  });
});

describe("額度（D-033）", () => {
  it("確認已寄出：結果不明移除，但仍算 1 封", () => {
    const stats = computeStats(data, new Set(["attempt-1"]), 1);
    assert.equal(stats.sentToday, 12);
  });

  it("確認沒寄出：釋放額度", () => {
    const stats = computeStats(data, new Set(["attempt-1"]), 0);
    assert.equal(stats.sentToday, 11);
  });
});

describe("新廠商提案", () => {
  it("按鈕和打字都開比對卡", () => {
    assert.deepEqual(openPendingCard(data, "proposal-1").card, { type: "proposal", proposalId: "proposal-1" });
    assert.deepEqual(respondToLeadText(data, "新廠商").card, { type: "proposal", proposalId: "proposal-1" });
    assert.deepEqual(respondToLeadText(data, "日安烘焙").card, { type: "proposal", proposalId: "proposal-1" });
  });

  it("說明會講出疑似重複的原因，並提醒不自動合併", () => {
    const text = openPendingCard(data, "proposal-1").assistantText;
    assert.match(text, /日安麵包坊/);
    assert.match(text, /Email 網域相同/);
    assert.match(text, /不會自動合併/);
  });
});

describe("新增任務", () => {
  it("一句話整理成任務卡，日期由程式算", () => {
    const turn = respondToLeadText(data, "下週三提醒我跟指導老師回報進度");
    assert.deepEqual(turn.card, { type: "task", title: "跟指導老師回報進度", date: "2026-12-09" });
    assert.match(turn.assistantText, /12\/9（三）/);
  });

  it("「＋ 新增任務」按鈕走同一個函式，開空白任務卡", () => {
    assert.deepEqual(respondToLeadText(data, "＋ 新增任務").card, { type: "task", title: "", date: null });
  });

  it("看不懂日期時仍開卡片，請使用者選日期", () => {
    const turn = startTask(data, "提醒我整理贊助名單");
    assert.deepEqual(turn.card, { type: "task", title: "整理贊助名單", date: null });
    assert.match(turn.assistantText, /選一天/);
  });
});
