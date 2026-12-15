// 匯入的兩支清洗 API（analyze、run）。AI 用假的，不呼叫真的模型、不花錢。

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { rawKeys, type ColumnTarget } from "../column-map.ts";
import { analyzeImport, MAX_RUN_ROWS, runImportBatch, type WashModels } from "../wash-handlers.ts";
import { UserFacingError } from "../../washing/http.ts";
import type { RowInterpretation } from "../../washing/interpretation.ts";

const csv = "廠商,Email,聯絡\n全家,family@example.com,LINE：@family\n萊爾富,hilife@example.com,\n";
const upload = () => {
  const form = new FormData();
  form.set("file", new File([csv], "old.csv", { type: "text/csv" }));
  return new Request("http://localhost:3000/api/import/analyze", { method: "POST", body: form });
};

const interpretation = (patch: Partial<RowInterpretation>): RowInterpretation => ({
  contactMethod: null, contactInfo: null, contactPerson: null, otherChannels: null,
  sponsorshipType: null, cashNtd: null, item: null, quantity: null, unit: null, ...patch,
});

function models(patch: Partial<WashModels> = {}): WashModels {
  return {
    suggest: async () => [
      { column: 0, target: "廠商名稱", confident: true },
      { column: 1, target: "Email", confident: true },
      { column: 2, target: "混合聯絡", confident: true },
    ],
    interpret: async (cells) => ({
      interpretations: new Map(cells.map((cell) => [cell.rowNumber, interpretation({ contactMethod: "LINE", contactInfo: "@family" })])),
      missingRows: [],
    }),
    ...patch,
  };
}

let logs: unknown[][] = [];
const originalError = console.error;
beforeEach(() => { logs = []; console.error = (...args: unknown[]) => logs.push(args); });
afterEach(() => { console.error = originalError; });

describe("analyze：讀檔＋欄位對應提案", () => {
  it("回傳欄位、整份資料列和提案；廠商名稱和看起來像聯絡資料的欄一律放 A 區", async () => {
    const data = await (await analyzeImport(upload(), models())).json();
    const [sheet] = data.sheets;
    assert.equal(sheet.source, "old.csv");
    assert.deepEqual(sheet.headers, ["廠商", "Email", "聯絡"]);
    assert.equal(sheet.rows.length, 2);
    assert.equal(sheet.aiAvailable, true);
    const zones = Object.fromEntries(sheet.proposals.map((p: { column: number; zone: string }) => [p.column, p.zone]));
    assert.deepEqual(zones, { 0: "A", 1: "A", 2: "A" });
  });

  it("AI 沒回應：不擋下，改用欄位名稱猜，全部放 A 區；紀錄不含檔案內容", async () => {
    const data = await (await analyzeImport(upload(), models({ suggest: async () => { throw new Error("全家 family@example.com"); } }))).json();
    const [sheet] = data.sheets;
    assert.equal(sheet.aiAvailable, false);
    assert.ok(sheet.proposals.every((p: { zone: string }) => p.zone === "A"));
    assert.ok(!JSON.stringify(logs).includes("family@example.com"));
  });
});

const TARGETS: ColumnTarget[] = ["廠商名稱", "Email", "混合聯絡"];
const map = { source: "old.csv", keys: rawKeys(["廠商", "Email", "聯絡"]), targets: TARGETS };
const runRequest = (body: unknown) =>
  new Request("http://localhost:3000/api/import/run", { method: "POST", body: JSON.stringify(body) });
const rows = [
  { id: "R2", rowNumber: 2, raw: { 廠商: "全家", Email: "family@example.com", 聯絡: "LINE：@family" } },
  { id: "R3", rowNumber: 3, raw: { 廠商: "萊爾富", Email: "hilife@example.com", 聯絡: "" } },
];

describe("run：清洗一批列", () => {
  it("只有混合欄有內容的列送 AI；回傳整理好的列", async () => {
    let sent = 0;
    const res = await runImportBatch(runRequest({ map, rows }), models({
      interpret: async (cells) => { sent = cells.length; return models().interpret(cells); },
    }));
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(sent, 1);
    assert.deepEqual(data.failedIds, []);
    assert.deepEqual(data.candidates.map((c: { vendorName: string }) => c.vendorName), ["全家", "萊爾富"]);
    assert.equal(data.candidates[0].email, "family@example.com");
  });

  it("AI 整批失敗：回 502 讓瀏覽器重試；AI 漏回的列放進 failedIds", async () => {
    const failed = await runImportBatch(runRequest({ map, rows }), models({ interpret: async () => { throw new Error("x"); } }));
    assert.equal(failed.status, 502);
    assert.equal((await failed.json()).code, "ai_failed");
    const missing = await runImportBatch(runRequest({ map, rows }), models({
      interpret: async () => ({ interpretations: new Map(), missingRows: [0] }),
    }));
    const data = await missing.json();
    assert.deepEqual(data.failedIds, ["R2"]);
    assert.equal(data.candidates.length, 1);
  });

  it("AI 拆出原文沒有的聯絡資料：不採用", async () => {
    const res = await runImportBatch(runRequest({ map, rows: [rows[0]] }), models({
      interpret: async () => ({ interpretations: new Map([[0, interpretation({ contactMethod: "LINE", contactInfo: "@fake", contactPerson: "王小明" })]]), missingRows: [] }),
    }));
    const [row] = (await res.json()).candidates;
    assert.notEqual(row.contactInfo, "@fake");
    assert.equal(row.contactPerson, "");
  });

  it("格式不對、欄位不在對應裡、超過上限：擋下", async () => {
    await assert.rejects(runImportBatch(runRequest({ map, rows: [{ ...rows[0], raw: { 偷塞: "x" } }] }), models()), UserFacingError);
    await assert.rejects(runImportBatch(runRequest({ map, rows: Array.from({ length: MAX_RUN_ROWS + 1 }, (_, i) => ({ ...rows[0], id: `R${i}` })) }), models()), UserFacingError);
    await assert.rejects(runImportBatch(runRequest({ map: { ...map, targets: ["封存", "封存", "封存"] }, rows }), models()), UserFacingError);
    await assert.rejects(runImportBatch(new Request("http://localhost:3000/x", { method: "POST", body: "not json" }), models()), UserFacingError);
  });
});
