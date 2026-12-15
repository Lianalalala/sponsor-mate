// 「核對這一批」（lib/import/verify.ts，GOAL-FIX F1）。試算表、資料庫、登入全部用假的，不連 Google。

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import type { CurrentUser } from "../current-member.ts";
import type { ActiveBatchRecord, BatchStore } from "../import/batch-store.ts";
import { missingImportColumns, REQUIRED_IMPORT_COLUMNS } from "../import/schema-check.ts";
import { assessBatch, countBatchRows, handleImportVerify, type VerifyDeps } from "../import/verify.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import type { SheetCell } from "../sheets/transport.ts";
import { STAGING_COLUMNS } from "../washing/staging.ts";
import { VENDOR_COLUMNS } from "../washing/write-plan.ts";

const BASE = "http://localhost:3000";
const CLUB = "11111111-1111-4111-8111-111111111111";
const BATCH = "IMP-20261216-101500";
const LEAD: CurrentUser = { id: "user-lead", email: "lead@example.com", name: "Lead", clubId: CLUB, role: "pr_lead" };
const MEMBER: CurrentUser = { ...LEAD, id: "user-member", role: "member" };
const NOW = new Date("2026-12-16T03:00:00.000Z");
const OLD = new Date(NOW.getTime() - 30 * 60 * 1000);

const vendorRow = (id: string, source: string) =>
  VENDOR_COLUMNS.map((c) => (c === "廠商ID" ? id : c === "廠商名稱" ? `廠商${id}` : c === "資料來源" ? source : ""));
const stagingRow = (id: string, batch: string) => STAGING_COLUMNS.map((c) => (c === "暫存ID" ? id : c === "匯入批次" ? batch : ""));

function tables(vendors: number, staging: number) {
  return {
    vendors: [[...VENDOR_COLUMNS], ["說明"], vendorRow("V-0001", "系統手動新增"),
      ...Array.from({ length: vendors }, (_, i) => vendorRow(`V-01${i}`, `Excel 匯入｜${BATCH}`))] as SheetCell[][],
    staging: [[...STAGING_COLUMNS], ["說明"], stagingRow("X-1", "IMP-20261201-000000"),
      ...Array.from({ length: staging }, (_, i) => stagingRow(`${BATCH}-R${i}`, BATCH))] as SheetCell[][],
  };
}

function fakeStore(active: ActiveBatchRecord | null) {
  const log: string[] = [];
  const store: BatchStore = {
    mappingsOf: async () => ({}),
    reserve: async () => { throw new Error("核對不應該保留批次"); },
    advance: async () => { throw new Error("不應該前進"); },
    complete: async () => { throw new Error("不應該標完成"); },
    markNeedsReview: async () => { throw new Error("不應該標等核對"); },
    active: async () => active,
    resolve: async (_id, note) => { log.push(`resolve ${note}`); },
    isResumable: async () => false,
  };
  return { store, log };
}

const batch = (patch: Partial<ActiveBatchRecord> = {}): ActiveBatchRecord => ({
  id: "row-1", batchId: BATCH, kind: "upload", status: "needs_review", step: "reserved", rowCount: 5, createdAt: OLD, ...patch,
});

function deps(store: BatchStore, data: ReturnType<typeof tables> | "unreadable", overrides: Partial<VerifyDeps> = {}): VerifyDeps {
  return {
    baseUrl: BASE,
    getUser: async () => LEAD,
    openSheet: async () => ({
      status: "ok",
      spreadsheetId: "sheet",
      client: {
        readValues: async (range) => {
          if (data === "unreadable") throw new Error("Google 503");
          return range.includes(SHEET_NAMES.vendors) ? data.vendors : data.staging;
        },
      },
    }),
    createStore: () => store,
    checkSchema: async () => [],
    now: () => NOW,
    ...overrides,
  };
}

const post = (body: unknown, origin = BASE) =>
  new Request(`${BASE}/api/import/verify`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });

async function call(body: unknown, d: VerifyDeps) {
  const response = await handleImportVerify(post(body), d);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, ...(await response.json()) };
}

const originalError = console.error;
beforeEach(() => { console.error = () => {}; });
afterEach(() => { console.error = originalError; });

describe("核對這一批：判斷規則（純函式）", () => {
  it("用「資料來源」「匯入批次」欄計算這一批寫進去的列，不算別批", () => {
    const t = tables(2, 3);
    assert.deepEqual(countBatchRows(t.vendors, t.staging, BATCH), { vendors: 2, staging: 3 });
  });
  it("找不到欄位（標題被改）回傳 null，不能當成沒寫入", () => {
    assert.equal(countBatchRows([["亂改"]], tables(0, 0).staging, BATCH), null);
  });
  it("上傳：都沒有→沒寫入；封存區列數＝列數→全寫入；其他→部分", () => {
    const b = { kind: "upload" as const, rowCount: 5, step: "reserved" as const };
    assert.equal(assessBatch(b, { vendors: 0, staging: 0 }), "none");
    assert.equal(assessBatch({ ...b, step: "vendors_update" }, { vendors: 2, staging: 5 }), "all");
    assert.equal(assessBatch(b, { vendors: 2, staging: 0 }), "partial");
    assert.equal(assessBatch(b, { vendors: 2, staging: 3 }), "partial");
  });
  it("步驟記到最後一步（只差標完成）→全寫入；補寫批次只看新增廠商與步驟", () => {
    assert.equal(assessBatch({ kind: "staging", rowCount: 4, step: "staging" }, { vendors: 0, staging: 0 }), "all");
    assert.equal(assessBatch({ kind: "staging", rowCount: 4, step: "reserved" }, { vendors: 0, staging: 0 }), "none");
    assert.equal(assessBatch({ kind: "staging", rowCount: 4, step: "vendors_create" }, { vendors: 1, staging: 0 }), "partial");
  });
  it("缺少的資料庫欄位", () => {
    const all = REQUIRED_IMPORT_COLUMNS.map(({ table, column }) => `${table}.${column}`);
    assert.deepEqual(missingImportColumns(all), []);
    assert.deepEqual(missingImportColumns(all.filter((key) => !key.endsWith("source_name"))), ["import_batch.source_name"]);
  });
});

describe("核對這一批：API", () => {
  it("一列都沒寫進去 → 自動解除（verified_nothing_written），可以重新匯入", async () => {
    const { store, log } = fakeStore(batch());
    const res = await call({ batchId: BATCH, action: "check" }, deps(store, tables(0, 0)));
    assert.equal(res.status, 200);
    assert.equal(res.assessment, "none");
    assert.equal(res.resolved, "verified_nothing_written");
    assert.deepEqual(log, ["resolve verified_nothing_written"]);
  });

  it("全部寫進去了 → 記成完成（verified_all_written）", async () => {
    const { store, log } = fakeStore(batch({ step: "vendors_update" }));
    const res = await call({ batchId: BATCH, action: "check" }, deps(store, tables(2, 5)));
    assert.equal(res.assessment, "all");
    assert.deepEqual(log, ["resolve verified_all_written"]);
  });

  it("只寫進一部分 → 先不改狀態，回報已寫入幾家；選「補寫剩下的」或「保留現狀並解除」才解除", async () => {
    const { store, log } = fakeStore(batch({ step: "vendors_create" }));
    const data = tables(2, 0);
    const res = await call({ batchId: BATCH, action: "check" }, deps(store, data));
    assert.equal(res.status, 200);
    assert.equal(res.assessment, "partial");
    assert.equal(res.vendorsWritten, 2);
    assert.equal(res.resolved, null);
    assert.deepEqual(log, []);

    assert.equal((await call({ batchId: BATCH, action: "resume" }, deps(store, data))).resolved, "verified_partial_resume");
    assert.equal((await call({ batchId: BATCH, action: "keep" }, deps(store, data))).resolved, "verified_partial_kept");
    assert.deepEqual(log, ["resolve verified_partial_resume", "resolve verified_partial_kept"]);
  });

  it("畫面的選項過期（重新讀表後不是部分寫入）：不解除，請重新核對", async () => {
    const { store, log } = fakeStore(batch());
    const res = await call({ batchId: BATCH, action: "keep" }, deps(store, tables(0, 0)));
    assert.equal(res.code, "changed");
    assert.deepEqual(log, []);
  });

  it("非公關長不能核對；來源不同不能核對", async () => {
    const { store, log } = fakeStore(batch());
    const member = await call({ batchId: BATCH, action: "check" }, deps(store, tables(0, 0), { getUser: async () => MEMBER }));
    assert.equal(member.status, 403);
    const evil = await handleImportVerify(post({ batchId: BATCH, action: "check" }, "https://evil.example"), deps(store, tables(0, 0)));
    assert.equal(evil.status, 403);
    assert.deepEqual(log, []);
  });

  it("讀不到試算表：說明原因、不改批次狀態", async () => {
    const { store, log } = fakeStore(batch());
    const res = await call({ batchId: BATCH, action: "check" }, deps(store, "unreadable"));
    assert.equal(res.code, "sheet_unreadable");
    assert.match(res.message, /稍後再試/);
    assert.deepEqual(log, []);
  });

  it("寫入中還不到 10 分鐘：可能還在寫，不改狀態", async () => {
    const { store, log } = fakeStore(batch({ status: "in_progress", createdAt: new Date(NOW.getTime() - 3 * 60 * 1000) }));
    const res = await call({ batchId: BATCH, action: "check" }, deps(store, tables(0, 0)));
    assert.equal(res.code, "too_early");
    assert.match(res.message, /7 分鐘後/);
    assert.deepEqual(log, []);
  });

  it("批次編號對不上（已處理過）、缺 migration：不解除", async () => {
    const { store, log } = fakeStore(batch());
    assert.equal((await call({ batchId: "IMP-20261216-999999", action: "check" }, deps(store, tables(0, 0)))).code, "not_active");
    assert.equal((await call({ batchId: BATCH, action: "check" }, deps(store, tables(0, 0), { checkSchema: async () => ["import_batch.source_name"] }))).code, "schema_outdated");
    assert.equal((await call({ batchId: BATCH, action: "delete" }, deps(store, tables(0, 0)))).code, "bad_request");
    assert.deepEqual(log, []);
  });

  it("補寫批次（從封存區）不能選補寫", async () => {
    const { store, log } = fakeStore(batch({ kind: "staging", step: "vendors_create" }));
    const res = await call({ batchId: BATCH, action: "resume" }, deps(store, tables(1, 0)));
    assert.equal(res.status, 409);
    assert.deepEqual(log, []);
  });
});
