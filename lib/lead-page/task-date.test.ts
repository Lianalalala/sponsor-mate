import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extractTask, parseTaskDate, weekdayOf } from "./task-date.ts";

// 假資料的今天：2026-12-04（週五）
const TODAY = "2026-12-04";

describe("parseTaskDate", () => {
  it("今天是週五", () => assert.equal(weekdayOf(TODAY), 5));

  const cases: [string, string][] = [
    ["今天", "2026-12-04"],
    ["明天", "2026-12-05"],
    ["後天", "2026-12-06"],
    ["大後天", "2026-12-07"],
    ["3天後", "2026-12-07"],
    ["下週三", "2026-12-09"],
    ["下星期一", "2026-12-07"],
    ["下禮拜日", "2026-12-13"],
    ["週五前", "2026-12-04"],
    ["週一", "2026-12-07"],
    ["這週日", "2026-12-06"],
    ["12/9", "2026-12-09"],
    ["12月9日", "2026-12-09"],
    ["12月9號", "2026-12-09"],
    ["1/5", "2027-01-05"],
    ["12/1", "2027-12-01"],
  ];
  for (const [text, expected] of cases) {
    it(`${text} → ${expected}`, () => assert.equal(parseTaskDate(text, TODAY)?.date, expected));
  }

  it("不存在的日期不算", () => assert.equal(parseTaskDate("2/30", TODAY), null));
  it("沒有日期回傳 null", () => assert.equal(parseTaskDate("跟指導老師回報進度", TODAY), null));
  it("跨年：12/30 的下週三是明年", () => assert.equal(parseTaskDate("下週三", "2026-12-30")?.date, "2027-01-06"));
  it("「前」會算進日期文字", () => assert.equal(parseTaskDate("週五前交企劃書", TODAY)?.phrase, "週五前"));
});

describe("extractTask", () => {
  it("拆出標題和日期", () => {
    assert.deepEqual(extractTask("下週三提醒我跟指導老師回報進度", TODAY), { title: "跟指導老師回報進度", date: "2026-12-09" });
  });

  it("日期在後面也可以", () => {
    assert.deepEqual(extractTask("提醒我確認場地，12/9 之前", TODAY), { title: "確認場地", date: "2026-12-09" });
  });

  it("沒有日期時 date 是 null", () => {
    assert.deepEqual(extractTask("新增任務：整理贊助名單", TODAY), { title: "整理贊助名單", date: null });
  });

  it("只按「＋ 新增任務」時標題是空的", () => {
    assert.deepEqual(extractTask("＋ 新增任務", TODAY), { title: "", date: null });
  });
});
