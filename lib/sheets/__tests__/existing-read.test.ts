// 讀社團試算表①②③（existing-read.ts）。全部用假的表格內容，不連 Google。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { EVENT_COLUMNS, RECORD_COLUMNS, VENDOR_COLUMNS } from "../../washing/write-plan.ts";
import { ExistingSheetError, parseExistingSheets, readExistingSheets } from "../existing-read.ts";
import { SHEET_NAMES } from "../schema.ts";
import type { SheetCell } from "../transport.ts";

const NOTE = ["（說明列）"];
const row = (columns: readonly string[], values: Record<string, SheetCell>): SheetCell[] => {
  const cells = columns.map((column) => values[column] ?? "");
  while (cells.length > 0 && cells.at(-1) === "") cells.pop(); // Google 會省略尾端空白格
  return cells;
};
const vendor = (values: Record<string, SheetCell>) => row(VENDOR_COLUMNS, values);
const event = (values: Record<string, SheetCell>) => row(EVENT_COLUMNS, values);
const record = (values: Record<string, SheetCell>) => row(RECORD_COLUMNS, values);

const tables = (patch: Partial<Record<"vendors" | "events" | "records", SheetCell[][]>> = {}) => ({
  vendors: [[...VENDOR_COLUMNS], NOTE],
  events: [[...EVENT_COLUMNS], NOTE],
  records: [[...RECORD_COLUMNS], NOTE],
  ...patch,
});

describe("讀社團試算表①②③", () => {
  it("剛建好的空表：三個清單都是空的", () => {
    assert.deepEqual(parseExistingSheets(tables()), { vendors: [], events: [], records: [], vendorRows: {}, vendorDetails: {} });
    // Google 回傳只有標題、連說明列都省略時也一樣
    assert.deepEqual(
      parseExistingSheets({ vendors: [[...VENDOR_COLUMNS]], events: [[...EVENT_COLUMNS]], records: [[...RECORD_COLUMNS]] }),
      { vendors: [], events: [], records: [], vendorRows: {}, vendorDetails: {} },
    );
  });

  it("轉成匯入比對用的格式；空白列略過", () => {
    const data = parseExistingSheets(tables({
      vendors: [
        [...VENDOR_COLUMNS], NOTE,
        vendor({ 廠商ID: "V-0001", 廠商名稱: " 全家 ", 主要聯絡方式: "Email", 主要聯絡資訊: "a@b.com", Email: "a@b.com",
          聯絡窗口: "王小明", 廠商主動要求停止聯絡: "是" }),
        [],
        vendor({ 廠商ID: "V-0002", 廠商名稱: "7-11", 主要聯絡方式: "飛鴿傳書", 電話: 912345678 }),
      ],
      events: [[...EVENT_COLUMNS], NOTE, event({ 活動ID: "E-0001", 活動名稱: "迎新", 活動狀態: "招商中" })],
      records: [[...RECORD_COLUMNS], NOTE, record({ 往來ID: "R-0001", 廠商ID: "V-0001", 活動ID: "E-0001" })],
    }));
    assert.deepEqual(data.vendors, [
      { id: "V-0001", name: "全家", email: "a@b.com", contactMethod: "Email", contactInfo: "a@b.com",
        contactPerson: "王小明", otherChannels: null, stopContact: true },
      // 不認得的聯絡方式當成沒填，不猜
      { id: "V-0002", name: "7-11", email: null, contactMethod: null, contactInfo: "",
        contactPerson: null, otherChannels: null, stopContact: false },
    ]);
    assert.deepEqual(data.events, [{ id: "E-0001", name: "迎新", status: "招商中" }]);
    assert.deepEqual(data.records, [{ id: "R-0001", vendorId: "V-0001", eventId: "E-0001" }]);
    assert.deepEqual(data.vendorRows, { "V-0001": 3, "V-0002": 5 });
  });

  it("標題被改過：停下來，不猜欄位", () => {
    const moved = [...VENDOR_COLUMNS];
    [moved[1], moved[2]] = [moved[2], moved[1]];
    for (const headers of [moved, VENDOR_COLUMNS.slice(0, -1), [...VENDOR_COLUMNS, "自己加的欄"], []]) {
      assert.throws(() => parseExistingSheets(tables({ vendors: [headers, NOTE] })), (error: unknown) =>
        error instanceof ExistingSheetError && error.sheet === SHEET_NAMES.vendors && error.rowNumber === null);
    }
  });

  it("有內容卻沒有 ID、ID 重複、超出欄位：指出分頁和列號，訊息不含儲存格內容", () => {
    const cases: [SheetCell[][], number][] = [
      [[[...VENDOR_COLUMNS], NOTE, vendor({ 廠商名稱: "機密廠商名" })], 3],
      [[[...VENDOR_COLUMNS], NOTE, vendor({ 廠商ID: "V-1", 廠商名稱: "a" }), vendor({ 廠商ID: "V-1", 廠商名稱: "機密廠商名" })], 4],
      [[[...VENDOR_COLUMNS], NOTE, [...vendor({ 廠商ID: "V-1" }), ...Array(16).fill(""), "機密廠商名"]], 3],
    ];
    for (const [table, rowNumber] of cases) {
      assert.throws(() => parseExistingSheets(tables({ vendors: table })), (error: unknown) => {
        assert.ok(error instanceof ExistingSheetError);
        assert.equal(error.rowNumber, rowNumber);
        assert.ok(!error.message.includes("機密廠商名"));
        return true;
      });
    }
  });

  it("每個分頁讀整頁一次；任何一頁讀不到就整個失敗", async () => {
    const ranges: string[] = [];
    const ok = { readValues: async (range: string) => {
      ranges.push(range);
      const t = tables();
      return range.includes(SHEET_NAMES.vendors) ? t.vendors : range.includes(SHEET_NAMES.events) ? t.events : t.records;
    } };
    await readExistingSheets(ok);
    assert.deepEqual(ranges.sort(), [`'${SHEET_NAMES.vendors}'`, `'${SHEET_NAMES.events}'`, `'${SHEET_NAMES.records}'`].sort());

    const broken = { readValues: async (range: string) => {
      if (range.includes(SHEET_NAMES.records)) throw new Error("network");
      return tables().vendors;
    } };
    await assert.rejects(readExistingSheets(broken));
  });
});
