// 確認欄位一頁看完全部（GOAL-FIX F2）：欄位分組、範例分頁判斷、整理失敗的說法。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { defaultSelection, exampleReason, failedRowsText, groupByHeaders } from "../sheet-groups.ts";

const sheet = (sheetName: string, rows = 10) => ({ sheetName, source: `寄信分配.xlsx｜${sheetName}`, rows: Array.from({ length: rows }, () => []) });

describe("欄位分組", () => {
  it("欄位名稱相同（忽略空白、大小寫）的分頁合成一組，不同的另成一組", () => {
    const groups = groupByHeaders([
      { headers: ["廠商", "Email", "備註"] },
      { headers: ["廠商", "電話"] },
      { headers: [" 廠商", "email", "備註 "] },
    ]);
    assert.deepEqual(groups, [{ indices: [0, 2] }, { indices: [1] }]);
  });
  it("欄位順序不同算不同組（對應是依欄位位置）", () => {
    assert.equal(groupByHeaders([{ headers: ["a", "b"] }, { headers: ["b", "a"] }]).length, 2);
  });
});

describe("範例分頁", () => {
  it("名稱含 example、範例、說明的分頁預設不勾，並寫出原因", () => {
    assert.match(exampleReason(sheet("example"), 2)!, /範例或說明/);
    assert.match(exampleReason(sheet("填寫範例"), 2)!, /「填寫範例」/);
    assert.match(exampleReason(sheet("使用說明"), 3)!, /範例或說明/);
    assert.equal(exampleReason(sheet("113 學年"), 2), null);
  });
  it("資料列很少（2 列以下）也當成範例", () => {
    assert.match(exampleReason(sheet("工作表2", 2), 2)!, /只有 2 列/);
    assert.equal(exampleReason(sheet("工作表2", 3), 2), null);
  });
  it("只有一個分頁時不判斷", () => {
    assert.equal(exampleReason(sheet("example", 1), 1), null);
  });
  it("2 個分頁、其中一個是範例：範例不勾，另一個勾", () => {
    assert.deepEqual(defaultSelection([sheet("寄信分配"), sheet("example")]), [true, false]);
  });
  it("全部都像範例時全部勾，避免什麼都沒選", () => {
    assert.deepEqual(defaultSelection([sheet("範例一"), sheet("範例二")]), [true, true]);
  });
});

describe("整理失敗的說法（不提第幾批）", () => {
  it("有 12 列沒整理好（第 101–150 列）", () => {
    assert.equal(failedRowsText([{ first: 101, last: 112 }]), "有 12 列沒整理好（第 101–112 列）");
    assert.equal(failedRowsText([{ first: 1, last: 50 }, { first: 151, last: 151 }]), "有 51 列沒整理好（第 1–50 列、第 151 列）");
    assert.doesNotMatch(failedRowsText([{ first: 1, last: 50 }]), /批/);
  });
  it("多個來源時帶上來源名稱", () => {
    assert.equal(failedRowsText([{ first: 3, last: 4, source: "a.xlsx" }], true), "有 2 列沒整理好（a.xlsx 第 3–4 列）");
  });
});
