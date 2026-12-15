// M5：匯入紀錄分頁、重新整理後的提示。純函式，不連資料庫。
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { activeNoticeOf, historyRowOf, resultCountsOf, sourceNameOf, type ImportHistoryRecord } from "../history.ts";

const record = (overrides: Partial<ImportHistoryRecord> = {}): ImportHistoryRecord => ({
  batchId: "IMP-20261216-140500",
  kind: "upload",
  status: "completed",
  rowCount: 120,
  createdAt: new Date("2026-12-16T06:05:00.000Z"),
  sourceName: "歷屆廠商.xlsx",
  resultCounts: { totalRows: 120, vendorsCreated: 96, vendorsUpdated: 4, archivedRows: 18 },
  requesterName: "王小明",
  ...overrides,
});

describe("檔名", () => {
  it("只取檔名（不含分頁），重複的只留一個", () => {
    assert.equal(sourceNameOf([{ source: "歷屆廠商.xlsx｜工作表1" }, { source: "歷屆廠商.xlsx｜工作表2" }, { source: "113 學年.csv" }]), "歷屆廠商.xlsx、113 學年.csv");
    assert.equal(sourceNameOf([]), null);
  });

  it("太長就截斷（資料庫上限 300 字）", () => {
    const name = sourceNameOf([{ source: `${"很長".repeat(200)}.xlsx` }])!;
    assert.equal(name.length, 300);
    assert.ok(name.endsWith("…"));
  });
});

describe("結果數字", () => {
  it("只存數字：新增、更新、留在封存區（疑似重複＋整理失敗＋缺名稱）", () => {
    const counts = resultCountsOf({
      totalRows: 100, vendorsCreated: 70, vendorsUpdated: 5, writtenRows: 80, noContact: 3, stopContact: 1,
      duplicateGroups: 4, duplicateRows: 9, failedRows: 6, noNameRows: 2, exactDuplicates: 3,
    });
    assert.deepEqual(counts, { totalRows: 100, vendorsCreated: 70, vendorsUpdated: 5, archivedRows: 17 });
  });
});

describe("紀錄分頁的一列", () => {
  it("時間（台北）、檔名、匯入者、列數、新增幾家、封存幾列、狀態", () => {
    assert.deepEqual(historyRowOf(record()), {
      batchId: "IMP-20261216-140500",
      createdAt: "2026/12/16 14:05",
      source: "歷屆廠商.xlsx",
      requester: "王小明",
      rows: "120",
      created: "96",
      archived: "18",
      status: "import_done",
    });
  });

  it("舊批次沒有檔名和結果數字：顯示「—」；補寫批次寫「舊資料封存區（補寫）」", () => {
    const old = historyRowOf(record({ sourceName: null, resultCounts: null, requesterName: null, status: "needs_review" }));
    assert.equal(old.source, "—");
    assert.equal(old.created, "—");
    assert.equal(old.archived, "—");
    assert.equal(old.requester, "—");
    assert.equal(old.status, "import_review");
    assert.equal(historyRowOf(record({ kind: "staging", sourceName: null })).source, "舊資料封存區（補寫）");
    assert.equal(historyRowOf(record({ status: "released" })).status, "import_released");
  });

  it("結果數字格式不對就當沒有", () => {
    assert.equal(historyRowOf(record({ resultCounts: { vendorsCreated: "很多" } })).created, "—");
    assert.equal(historyRowOf(record({ resultCounts: JSON.stringify({ totalRows: 1, vendorsCreated: 1, vendorsUpdated: 0, archivedRows: 0 }) })).created, "1");
  });
});

describe("重新整理後的提示（沿用 BatchStore 規則）", () => {
  it("沒有進行中的批次就不提示", () => {
    assert.equal(activeNoticeOf(null), null);
  });

  it("寫入中：提醒等它完成、不要重送", () => {
    const notice = activeNoticeOf({ status: "in_progress", createdAt: new Date("2026-12-16T06:05:00.000Z") })!;
    assert.match(notice.title, /正在寫入中（2026\/12\/16 14:05 開始）/u);
    assert.match(notice.body, /不要重新上傳同一份檔案/u);
  });

  it("待核對：提醒不能再匯入", () => {
    const notice = activeNoticeOf({ status: "needs_review", createdAt: new Date() })!;
    assert.match(notice.title, /需要核對/u);
    assert.match(notice.body, /核對完成前不能再匯入/u);
  });
});
