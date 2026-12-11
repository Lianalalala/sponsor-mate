import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leadPageData as data } from "./mock-data.ts";
import type { LeadPageData } from "./types.ts";
import { buildPendingList, computeStats, formatTime, upcomingTimeline } from "./view.ts";

describe("computeStats", () => {
  it("今日已寄＝確定寄出＋今天結果不明的（D-033 確認前先占額度）", () => {
    const stats = computeStats(data);
    assert.deepEqual(stats, { reviews: 2, unknown: 1, proposals: 1, sentToday: 12, dailyLimit: 30, unassignedVendors: 4 });
  });

  it("結果不明確認後（resolved）就不再占額度、不再計入", () => {
    const stats = computeStats(data, new Set(["attempt-1", "review-1"]));
    assert.equal(stats.unknown, 0);
    assert.equal(stats.sentToday, 11);
    assert.equal(stats.reviews, 1);
  });

  it("昨天的結果不明不占今天的額度", () => {
    const yesterday: LeadPageData = {
      ...data,
      unknownSends: data.unknownSends.map((u) => ({ ...u, sentAt: "2026-12-03T21:40+08:00" })),
    };
    assert.equal(computeStats(yesterday).sentToday, 11);
    assert.equal(computeStats(yesterday).unknown, 1);
  });
});

describe("buildPendingList", () => {
  it("依暫定緊急度排序：結果不明 → 待審 → 新廠商 → 系統建議 → 我建的", () => {
    const rows = buildPendingList(data);
    assert.deepEqual(rows.map((r) => r.kind), ["unknown", "review", "review", "proposal", "suggestion", "suggestion", "own_task"]);
  });

  it("同類型時間早的在前；修改後重送會標出來", () => {
    const reviews = buildPendingList(data).filter((r) => r.kind === "review");
    assert.deepEqual(reviews.map((r) => r.id), ["review-1", "review-2"]);
    assert.match(reviews[1].title, /修改後重送/);
    assert.equal(reviews[0].detail, "小美送審・今天 10:12");
  });

  it("時間軸上今天到期的事移到待處理；之後的不會", () => {
    const rows = buildPendingList(data);
    assert.ok(rows.some((r) => r.id === "tl-1" && r.detail === "今天截止"));
    assert.ok(!rows.some((r) => r.id === "tl-4"));
  });

  it("過期的組員期限變成系統提醒，標已過期", () => {
    const rows = buildPendingList({ ...data, today: "2026-12-06" });
    const row = rows.find((r) => r.id === "tl-2");
    assert.equal(row?.kind, "suggestion");
    assert.equal(row?.detail, "組員期限・12/5 已過期");
  });

  it("處理掉的不再顯示", () => {
    const rows = buildPendingList(data, new Set(["attempt-1", "tl-1"]));
    assert.ok(!rows.some((r) => r.id === "attempt-1" || r.id === "tl-1"));
  });
});

describe("upcomingTimeline", () => {
  it("只列今天之後 14 天內，依日期排序", () => {
    assert.deepEqual(upcomingTimeline(data.timeline, data.today).map((t) => t.id), ["tl-2", "tl-3", "tl-4", "tl-5", "tl-6"]);
  });

  it("第 14 天算在內，第 15 天不算", () => {
    const items = [
      { id: "d14", date: "2026-12-18", kind: "own_task", title: "" },
      { id: "d15", date: "2026-12-19", kind: "own_task", title: "" },
    ] as const;
    assert.deepEqual(upcomingTimeline(items, "2026-12-04").map((t) => t.id), ["d14"]);
  });
});

describe("formatTime", () => {
  it("今天寫今天，其他寫月/日", () => {
    assert.equal(formatTime("2026-12-04T10:12+08:00", "2026-12-04"), "今天 10:12");
    assert.equal(formatTime("2026-12-03T21:40+08:00", "2026-12-04"), "12/3 21:40");
  });
});
