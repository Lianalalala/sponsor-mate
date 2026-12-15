// GET /api/import/pending：封存區待處理統計（不寫入）。試算表、資料庫都用假的。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CurrentUser } from "../../current-member.ts";
import type { BatchStore } from "../batch-store.ts";
import type { ImportWriteClient } from "../commit.ts";
import { handlePending } from "../pending-http.ts";
import { SHEET_NAMES } from "../../sheets/schema.ts";
import type { SheetCell } from "../../sheets/transport.ts";
import { STAGING_COLUMNS } from "../../washing/staging.ts";
import { EVENT_COLUMNS, RECORD_COLUMNS, VENDOR_COLUMNS } from "../../washing/write-plan.ts";

const LEAD: CurrentUser = { id: "u", email: "lead@example.com", name: "L", clubId: "c", role: "pr_lead" };
const row = (cells: Record<string, string | number>) => STAGING_COLUMNS.map((column) => cells[column] ?? "");
const base = { 匯入批次: "IMP-20261213-090000", 來源檔名: "old.xlsx", 原始資料: "{}", 確認狀態: "待處理" };

function client(staging: SheetCell[][]): ImportWriteClient {
  const tables: Record<string, SheetCell[][]> = {
    [SHEET_NAMES.vendors]: [[...VENDOR_COLUMNS], ["說明"]],
    [SHEET_NAMES.events]: [[...EVENT_COLUMNS], ["說明"]],
    [SHEET_NAMES.records]: [[...RECORD_COLUMNS], ["說明"]],
    [SHEET_NAMES.staging]: [[...STAGING_COLUMNS], ["說明"], ...staging],
  };
  const pick = (range: string) => Object.entries(tables).find(([name]) => range.includes(name))![1];
  return {
    readValues: async (range) => pick(range),
    appendRows: async () => { throw new Error("不應該寫入"); },
    updateRanges: async () => { throw new Error("不應該寫入"); },
  };
}

const store: BatchStore = {
  mappingsOf: async () => ({}),
  reserve: async () => { throw new Error("不應該登記"); },
  advance: async () => {}, complete: async () => {}, markNeedsReview: async () => {},
  active: async () => null, resolve: async () => {}, isResumable: async () => false,
};

describe("封存區待處理統計", () => {
  it("分成疑似重複、整理失敗、舊版匯入；已寫入、不匯入不算", async () => {
    const staging = [
      row({ ...base, 暫存ID: "A-1", 原始列號: 2, 廠商名稱: "青丘烘焙", Email: "a@example.com", 主要聯絡方式: "Email", 待確認原因: "疑似重複（DUP-01）", 疑似重複群組: "DUP-01" }),
      row({ ...base, 暫存ID: "A-2", 原始列號: 3, 廠商名稱: "青丘烘焙", Email: "a@example.com", 主要聯絡方式: "Email", 待確認原因: "疑似重複（DUP-01）", 疑似重複群組: "DUP-01" }),
      row({ ...base, 暫存ID: "A-3", 原始列號: 4, 待確認原因: "整理失敗" }),
      row({ ...base, 暫存ID: "A-4", 原始列號: 5, 廠商名稱: "紙舟", 待確認原因: "舊狀態不能直接採用" }),
      row({ ...base, 暫存ID: "A-5", 原始列號: 6, 廠商名稱: "全家", 確認狀態: "已寫入" }),
      row({ ...base, 暫存ID: "A-6", 原始列號: 7, 確認狀態: "不匯入" }),
    ];
    const res = await handlePending({ allowed: true, user: LEAD }, {
      openSheet: async () => ({ status: "ok", client: client(staging), spreadsheetId: "s" }),
      createStore: () => store,
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(data.counts, { duplicateRows: 2, duplicateGroups: 1, failedRows: 1, legacyRows: 1, unreadable: 0 });
    assert.equal(data.groups[0].rows.length, 2);
    assert.equal(data.failed[0].stagingId, "A-3");
    assert.equal(data.failed[0].map, null);
  });

  it("只看指定批次：別批留下的列不算；批次編號格式不對就擋下", async () => {
    const staging = [row({ ...base, 暫存ID: "A-3", 原始列號: 4, 待確認原因: "整理失敗" })];
    const deps = { openSheet: async () => ({ status: "ok" as const, client: client(staging), spreadsheetId: "s" }), createStore: () => store };
    const other = await (await handlePending({ allowed: true, user: LEAD }, deps, ["IMP-20261213-100000"])).json();
    assert.equal(other.counts.failedRows, 0);
    const same = await (await handlePending({ allowed: true, user: LEAD }, deps, ["IMP-20261213-090000"])).json();
    assert.equal(same.counts.failedRows, 1);
    assert.equal((await handlePending({ allowed: true, user: LEAD }, deps, ["亂寫"])).status, 400);
  });
});
