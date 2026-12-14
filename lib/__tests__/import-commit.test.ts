// 匯入舊資料「照計畫寫入」（lib/import/commit.ts）。試算表、資料庫、登入全部用假的，不連 Google、不呼叫 AI。

import assert from "node:assert/strict";
import { beforeEach, afterEach, describe, it } from "node:test";

import type { CurrentUser } from "../current-member.ts";
import type { ImportBatchStep } from "../db/index.ts";
import type { BatchReservation, BatchStore } from "../import/batch-store.ts";
import { handleImportCommit, type CommitDeps, type ImportWriteClient } from "../import/commit.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsError, type SheetCell } from "../sheets/transport.ts";
import { washTable, type ColumnMapping, type WashedRow } from "../washing/pipeline.ts";
import { STAGING_COLUMNS } from "../washing/staging.ts";
import {
  EMPTY_CHOICES,
  EVENT_COLUMNS,
  reviewImport,
  RECORD_COLUMNS,
  VENDOR_COLUMNS,
  type ImportChoices,
} from "../washing/write-plan.ts";

const BASE = "http://localhost:3000";
const CLUB = "11111111-1111-4111-8111-111111111111";
const SHEET = "fakeSheet_DO_NOT_LEAK";
const BATCH = "IMP-20261204-153000";
const LEAD: CurrentUser = { id: "user-lead", email: "lead@example.com", name: "Lead", clubId: CLUB, role: "pr_lead" };

const mapping: ColumnMapping = { vendorName: [0], contact: [1], contactDate: [2], status: [3], eventLabel: [4], owner: [5] };
const rows: WashedRow[] = washTable({
  headers: ["廠商", "聯絡", "日期", "狀態", "活動", "負責人"],
  rows: [
    ["全家", "family@example.com", "2025/3/1", "已合作", "2025 迎新", "小明"],
    ["萊爾富", "hilife@example.com", "2025/3/2", "已合作", "2025 迎新", "小華"],
  ],
}, mapping).rows;

/** 兩列都確認、舊活動「2025 迎新」建立為歷史活動 */
const choices: ImportChoices = {
  ...EMPTY_CHOICES,
  actions: Object.fromEntries(rows.map((row) => [row.rowNumber, "confirm"])),
  eventByLabel: { "2025 迎新": { kind: "history", name: "2025 迎新" } },
};

// ---------- 假的試算表 ----------

type Tables = Record<"vendors" | "events" | "records" | "staging", SheetCell[][]>;
const emptyTables = (): Tables => ({
  vendors: [[...VENDOR_COLUMNS], ["說明"]],
  events: [[...EVENT_COLUMNS], ["說明"]],
  records: [[...RECORD_COLUMNS], ["說明"]],
  staging: [[...STAGING_COLUMNS], ["說明"]],
});
const keyOf = (range: string) =>
  (Object.entries(SHEET_NAMES).find(([, name]) => range.includes(name))?.[0] ?? "") as keyof Tables;

function fakeSheet(tables: Tables, failAt?: { sheet: keyof Tables | "update"; outcome: SheetsError["writeOutcome"] }) {
  const writes: string[] = [];
  const reads: string[] = [];
  const client: ImportWriteClient = {
    readValues: async (range) => { reads.push(keyOf(range)); return tables[keyOf(range)].map((row) => [...row]); },
    appendRows: async (range, newRows) => {
      const key = keyOf(range);
      if (failAt?.sheet === key) throw new SheetsError("request_failed", failAt.outcome);
      writes.push(key);
      tables[key].push(...newRows.map((row) => [...row]));
    },
    updateRanges: async (data) => {
      if (failAt?.sheet === "update") throw new SheetsError("request_failed", failAt.outcome);
      writes.push("update");
      for (const { range, values } of data) {
        const match = /!([A-Z])(\d+)$/.exec(range)!;
        tables.vendors[Number(match[2]) - 1][match[1].charCodeAt(0) - 65] = values[0][0];
      }
    },
  };
  return { client, writes, reads };
}

// ---------- 假的批次紀錄 ----------

function fakeStore(reserveResult?: BatchReservation, options: {
  failAdvance?: ImportBatchStep; afterReserve?: () => void | Promise<void>; failReview?: boolean;
} = {}) {
  const log: string[] = [];
  const store: BatchStore = {
    reserve: async (input) => {
      log.push(`reserve ${input.batchId} ${input.rowCount}`);
      await options.afterReserve?.();
      return reserveResult ?? { status: "reserved", id: "batch-1" };
    },
    advance: async (_id, step) => {
      if (options.failAdvance === step) throw new Error("db down");
      log.push(`advance ${step}`);
    },
    complete: async () => {
      log.push("complete");
    },
    markNeedsReview: async (_id, reason) => {
      if (options.failReview) throw new Error("private storage error");
      log.push(`review ${reason}`);
    },
  };
  return { store, log };
}

function deps(overrides: Partial<CommitDeps> & { client?: ImportWriteClient; store?: BatchStore } = {}): CommitDeps {
  return {
    baseUrl: BASE,
    getUser: async () => LEAD,
    openSheet: async () => ({ status: "ok", client: overrides.client ?? fakeSheet(emptyTables()).client, spreadsheetId: SHEET }),
    createStore: () => overrides.store ?? fakeStore().store,
    now: () => new Date("2026-12-04T07:30:00.000Z"),
    ...overrides,
  };
}

const body = (patch: Record<string, unknown> = {}) => ({ batchId: BATCH, sourceName: "old.xlsx", rows, choices, ...patch });
const post = (payload: unknown = body(), headers: Record<string, string> = { origin: BASE }) =>
  new Request(`${BASE}/api/import/commit`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });

async function result(response: Response) {
  const data = await response.json();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(!JSON.stringify(data).includes(SHEET));
  return { status: response.status, ...data };
}

let logs: unknown[][] = [];
const originalError = console.error;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = async () => { throw new Error("No real network allowed in import tests"); };
  logs = [];
  console.error = (...args: unknown[]) => logs.push(args);
});
afterEach(() => {
  console.error = originalError;
  globalThis.fetch = originalFetch;
});

describe("匯入舊資料：照計畫寫入", () => {
  it("正常：依 ②→①→③→⑤ 寫入，每一步都記下來，資料來源帶批次編號", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
    assert.equal(res.status, 200);
    assert.deepEqual(res.counts, { events: 1, vendorsCreated: 2, vendorsUpdated: 0, records: 2, staging: 2 });
    assert.deepEqual(sheet.writes, ["events", "vendors", "records", "staging"]);
    assert.deepEqual(sheet.reads, ["vendors", "events", "records", "vendors", "events", "records"]);
    assert.deepEqual(log, [
      `reserve ${BATCH} 2`,
      "advance events", "advance vendors_create", "advance vendors_update", "advance records", "advance staging",
      "complete",
    ]);
    const source = VENDOR_COLUMNS.indexOf("資料來源");
    assert.equal(tables.vendors[2][source], `Excel 匯入｜${BATCH}`);
    assert.equal(tables.events[2][EVENT_COLUMNS.indexOf("資料來源")], `Excel 匯入｜${BATCH}`);
    // ⑤的建立人／建立時間用伺服器的登入者和時間，不用瀏覽器送來的
    assert.equal(tables.staging[2][STAGING_COLUMNS.indexOf("建立人")], LEAD.email);
    assert.equal(tables.staging[2][STAGING_COLUMNS.indexOf("匯入批次")], BATCH);
  });

  it("確認之後有人在①加了同名廠商：整批不寫、不登記批次，告訴公關長是哪幾列", async () => {
    const tables = emptyTables();
    const vendor = VENDOR_COLUMNS.map((column) =>
      column === "廠商ID" ? "V-0001" : column === "廠商名稱" ? "全家" : column === "Email" ? "family@example.com" : "");
    tables.vendors.push(vendor);
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
    assert.equal(res.status, 409);
    assert.equal(res.code, "changed");
    assert.deepEqual(res.rows, [rows[0].rowNumber]);
    assert.deepEqual(sheet.writes, []);
    assert.deepEqual(log, []);
  });

  it("對到①既有廠商：只改那一列的指定儲存格（RAW），停止聯絡不會被改回否", async () => {
    const tables = emptyTables();
    const existing = VENDOR_COLUMNS.map((column) => ({
      廠商ID: "V-0007", 廠商名稱: "全家", Email: "old@example.com", 廠商主動要求停止聯絡: "是",
    } as Record<string, string>)[column] ?? "");
    tables.vendors.push(existing);
    // 找出「全家」這個廠商單位，選擇對到既有的 V-0007
    const context = {
      vendors: [{ id: "V-0007", name: "全家", email: "old@example.com", contactMethod: null, contactInfo: "",
        contactPerson: null, otherChannels: null, stopContact: true }],
      events: [], records: [],
      batch: { batchId: BATCH, sourceName: "old.xlsx", createdAt: "", createdBy: "" },
    };
    const unit = [...reviewImport(rows, choices, context).units.values()].find((item) => item.candidates.length > 0)!;
    const withMatch: ImportChoices = { ...choices, vendorMatch: { [unit.key]: "V-0007" } };
    // 對到既有廠商後才會出現欄位不一致；Email 選新的那個
    const conflicts = reviewImport(rows, withMatch, context).units.get(unit.key)!.conflicts;
    assert.deepEqual(conflicts.map((c) => c.field), ["Email"]);
    const matched: ImportChoices = { ...withMatch, fieldChoices: { [unit.key]: { Email: "family@example.com" } } };
    const sheet = fakeSheet(tables);
    const res = await result(await handleImportCommit(post(body({ choices: matched })), deps({ client: sheet.client })));
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(res.counts.vendorsCreated, 1);
    assert.equal(res.counts.vendorsUpdated, 1);
    assert.ok(sheet.writes.includes("update"));
    assert.equal(tables.vendors[2][VENDOR_COLUMNS.indexOf("廠商ID")], "V-0007");
    assert.equal(tables.vendors[2][VENDOR_COLUMNS.indexOf("Email")], "family@example.com");
    assert.equal(tables.vendors[2][VENDOR_COLUMNS.indexOf("廠商主動要求停止聯絡")], "是");
  });

  it("寫到一半失敗：標成等核對、停在那一步，不繼續寫、不重寫", async () => {
    for (const outcome of ["unknown", "rejected"] as const) {
      const sheet = fakeSheet(emptyTables(), { sheet: "records", outcome });
      const { store, log } = fakeStore();
      const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
      assert.equal(res.status, 502);
      assert.equal(res.code, "needs_review");
      assert.deepEqual(sheet.writes, ["events", "vendors"]);
      assert.deepEqual(log.slice(-2), [
        "advance vendors_update",
        `review write_failed_records${outcome === "unknown" ? "_unknown" : ""}`,
      ]);
    }
  });

  it("寫好了卻記不下進度：也標成等核對，不往下寫", async () => {
    const sheet = fakeSheet(emptyTables());
    const { store, log } = fakeStore(undefined, { failAdvance: "vendors_create" });
    const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
    assert.equal(res.code, "needs_review");
    assert.deepEqual(sheet.writes, ["events", "vendors"]);
    assert.equal(log.at(-1), "review progress_unrecorded_vendors_create");
  });

  it("同一批已寫過、別批寫入中、上一批等核對、試算表被換掉：都不寫", async () => {
    const cases: [BatchReservation, string][] = [
      [{ status: "already_done" }, "already_done"],
      [{ status: "busy", batchId: "IMP-20261204-120000", batchStatus: "in_progress" }, "busy"],
      [{ status: "busy", batchId: "IMP-20261204-120000", batchStatus: "needs_review" }, "needs_review"],
      [{ status: "sheet_changed" }, "changed"],
    ];
    for (const [reservation, code] of cases) {
      const sheet = fakeSheet(emptyTables());
      const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store: fakeStore(reservation).store })));
      assert.equal(res.status, 409);
      assert.equal(res.code, code);
      assert.deepEqual(sheet.writes, []);
    }
  });

  it("權限與來源：別的網站、沒登入、組員都擋下，連試算表都不讀", async () => {
    let opened = false;
    const watch = (extra: Partial<CommitDeps>) => deps({
      ...extra,
      openSheet: async () => {
        opened = true;
        return { status: "ok", client: fakeSheet(emptyTables()).client, spreadsheetId: SHEET };
      },
    });
    assert.equal((await result(await handleImportCommit(post(body(), { origin: "https://evil.example" }), watch({})))).code, "bad_request");
    assert.equal((await result(await handleImportCommit(post(), watch({ getUser: async () => null })))).code, "not_signed_in");
    assert.equal((await result(await handleImportCommit(post(), watch({ getUser: async () => ({ ...LEAD, role: "member" }) })))).code, "forbidden");
    assert.equal(opened, false);
  });

  it("格式不對或超過 500 列：不讀試算表、不登記", async () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ ...rows[0], rowNumber: i + 2 }));
    const bads: unknown[] = [
      "not json",
      body({ batchId: "IMP-1" }),
      body({ sourceName: "" }),
      body({ rows: [] }),
      body({ rows: many }),
      body({ rows: [rows[0], rows[0]] }),
      body({ choices: { actions: {} } }),
    ];
    for (const bad of bads) {
      const { store, log } = fakeStore();
      const res = await result(await handleImportCommit(post(bad), deps({ store })));
      assert.equal(res.status, 400, JSON.stringify(bad).slice(0, 60));
      assert.deepEqual(log, []);
    }
  });

  it("還沒有社團資料庫：請先建立", async () => {
    const res = await result(await handleImportCommit(post(), deps({ openSheet: async () => ({ status: "no_spreadsheet" }) })));
    assert.equal(res.code, "no_spreadsheet");
  });

  it("試算表讀不到：不登記批次；紀錄只有代碼", async () => {
    const client: ImportWriteClient = {
      readValues: async () => {
        throw new SheetsError("request_failed", "not_attempted", 503, "backendError");
      },
      appendRows: async () => assert.fail("不應寫入"),
      updateRanges: async () => assert.fail("不應寫入"),
    };
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post(), deps({ client, store })));
    assert.equal(res.code, "sheet_unreadable");
    assert.deepEqual(log, []);
    assert.ok(!JSON.stringify(logs).includes("全家"));
    assert.deepEqual(logs.at(-1), ["import commit: 讀取社團試算表失敗",
      { code: "request_failed", status: 503, reason: "backendError" }]);
  });

  it("兩請求交錯：A 先讀、B 保留並完成、A 才保留；A 不使用 B 已占用的 ID", { timeout: 3000 }, async () => {
    const tables = emptyTables();
    const a = fakeSheet(tables);
    const b = fakeSheet(tables);
    const order: string[] = [];
    let signalA!: () => void;
    let releaseA!: () => void;
    const aRead = new Promise<void>((resolve) => { signalA = resolve; });
    const bDone = new Promise<void>((resolve) => { releaseA = resolve; });
    const aStore = fakeStore(undefined, { afterReserve: async () => {
      order.push("A initial read done"); signalA(); await bDone;
      order.push("A reserved after B commit");
    } });
    const pendingA = handleImportCommit(post(), deps({ client: a.client, store: aStore.store }));
    await aRead;
    // B 是另一個完整請求，經由正式 handler 寫入，不是直接修改 mock 回傳計畫。
    const bRows = washTable({ headers: ["廠商", "聯絡", "日期", "狀態", "活動", "負責人"],
      rows: [["另一家廠商", "other@example.invalid", "2025/3/1", "已合作", "2025 迎新", "小明"]] }, mapping).rows;
    const bChoices = { ...choices, actions: { [bRows[0].rowNumber]: "confirm" } };
    const completedB = await result(await handleImportCommit(post(body({
      batchId: "IMP-20261204-153001", rows: bRows, choices: bChoices,
    })), deps({ client: b.client })));
    assert.equal(completedB.status, 200);
    order.push("B committed"); releaseA();
    const stoppedA = await result(await pendingA);
    assert.equal(stoppedA.code, "needs_review");
    assert.deepEqual(order, ["A initial read done", "B committed", "A reserved after B commit"]);
    assert.deepEqual(a.writes, []);
    assert.deepEqual(b.writes, ["events", "vendors", "records", "staging"]);
    assert.equal(aStore.log.at(-1), "review prewrite_plan_changed");
  });

  for (const key of ["vendors", "events", "records"] as const) {
    it(`保留期間 ${key} 的 ID 被占用／資料改變：整批零寫入且保留待核對`, async () => {
      const tables = emptyTables();
      const sheet = fakeSheet(tables);
      const { store, log } = fakeStore(undefined, { afterReserve: () => {
        if (key === "vendors") tables.vendors.push(VENDOR_COLUMNS.map((c) =>
          c === "廠商ID" ? "V-0001" : c === "廠商名稱" ? "全家" : ""));
        if (key === "events") tables.events.push(EVENT_COLUMNS.map((c) =>
          c === "活動ID" ? "E-0001" : c === "活動名稱" ? "另一個活動" : ""));
        if (key === "records") tables.records.push(RECORD_COLUMNS.map((c) =>
          c === "往來ID" ? "R-0001" : c === "廠商ID" ? "V-0001" : c === "活動ID" ? "E-0001" : ""));
      } });
      const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
      assert.equal(res.code, "needs_review");
      assert.deepEqual(sheet.writes, []);
      assert.equal(log.at(-1), "review prewrite_plan_changed");
      assert.ok(!log.includes("complete"));
    });
  }

  it("更新目標保留後由第 3 列移到第 4 列：不覆寫原第 3 列", async () => {
    const tables = emptyTables();
    tables.vendors.push(VENDOR_COLUMNS.map((c) => ({ 廠商ID: "V-0007", 廠商名稱: "全家", Email: "old@example.invalid" } as Record<string, string>)[c] ?? ""));
    const context = { vendors: [{ id: "V-0007", name: "全家", email: "old@example.invalid", contactMethod: null,
      contactInfo: "", contactPerson: null, otherChannels: null, stopContact: false }], events: [], records: [],
      batch: { batchId: BATCH, sourceName: "old.xlsx", createdAt: "", createdBy: "" } };
    const unit = [...reviewImport(rows, choices, context).units.values()].find((item) => item.candidates.length > 0)!;
    const matched: ImportChoices = { ...choices, vendorMatch: { [unit.key]: "V-0007" },
      fieldChoices: { [unit.key]: { Email: "family@example.com" } } };
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore(undefined, { afterReserve: () => { tables.vendors.splice(2, 0, []); } });
    const res = await result(await handleImportCommit(post(body({ choices: matched })), deps({ client: sheet.client, store })));
    assert.equal(res.code, "needs_review");
    assert.deepEqual(sheet.writes, []);
    assert.deepEqual(tables.vendors[2], []);
    assert.equal(tables.vendors[3][VENDOR_COLUMNS.indexOf("Email")], "old@example.invalid");
    assert.equal(log.at(-1), "review prewrite_plan_changed");
  });

  for (const failure of ["read", "schema", "missing_id", "binding", "unbound", "role", "club", "session", "identity"] as const) {
    it(`保留後 ${failure} 失敗：零 append／update，不洩漏資料、不釋放保留`, async () => {
      const tables = emptyTables();
      const sheet = fakeSheet(tables);
      let reserved = false;
      const { store, log } = fakeStore(undefined, { afterReserve: () => {
        reserved = true;
        if (failure === "schema") tables.records[0].push("不可信欄位");
        if (failure === "missing_id") tables.vendors.push(["", "private vendor"]);
      } });
      const client: ImportWriteClient = { ...sheet.client, readValues: async (range) => {
        if (reserved && failure === "read") throw new Error("private google response");
        return sheet.client.readValues(range);
      } };
      const res = await result(await handleImportCommit(post(), deps({ store,
        getUser: async () => !reserved ? LEAD : failure === "session" ? null : {
          ...LEAD, role: failure === "role" ? "member" : "pr_lead",
          clubId: failure === "club" ? "another-club" : CLUB, id: failure === "identity" ? "another-user" : LEAD.id,
        },
        openSheet: async (user) => {
          assert.equal(user.clubId, CLUB);
          if (reserved && failure === "unbound") return { status: "no_spreadsheet" };
          return { status: "ok", client, spreadsheetId: reserved && failure === "binding" ? "another-sheet" : SHEET };
        },
      })));
      assert.equal(res.code, "needs_review");
      assert.deepEqual(sheet.writes, []);
      assert.ok(log.at(-1)?.startsWith("review prewrite_"));
      assert.ok(!JSON.stringify([res, logs]).includes("private"));
    });
  }

  it("保留後重驗的 client 才能寫入；前端 clubId／spreadsheetId 不被採用", async () => {
    const tables = emptyTables();
    const first = fakeSheet(tables);
    const second = fakeSheet(tables);
    let opened = 0;
    const d = deps({ openSheet: async (user) => {
      assert.equal(user.clubId, CLUB);
      return { status: "ok", spreadsheetId: SHEET, client: ++opened === 1 ? first.client : second.client };
    } });
    const res = await result(await handleImportCommit(post(body({ clubId: "attacker-club", spreadsheetId: "attacker-sheet" })), d));
    assert.equal(res.status, 200);
    assert.deepEqual(first.writes, []);
    assert.deepEqual(second.writes, ["events", "vendors", "records", "staging"]);
  });

  it("重驗失敗且 needs_review 保存失敗：仍零寫入、不假裝完成或解除批次", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore(undefined, { afterReserve: () => { tables.vendors.push(["V-0001", "changed"]); }, failReview: true });
    const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
    assert.equal(res.code, "needs_review");
    assert.deepEqual(sheet.writes, []);
    assert.equal(log.length, 1);
  });

  it("寫入結果 unknown 後，第二請求被持久化待核對擋住，不再次 append", async () => {
    const sheet = fakeSheet(emptyTables());
    let state: "open" | "in_progress" | "needs_review" = "open";
    let attempts = 0;
    const store: BatchStore = { reserve: async () => {
      if (state !== "open") return { status: "busy", batchId: BATCH, batchStatus: state };
      state = "in_progress"; return { status: "reserved", id: "offline-batch" };
    }, advance: async () => {}, complete: async () => assert.fail("不能完成 unknown"),
    markNeedsReview: async () => { state = "needs_review"; } };
    const client: ImportWriteClient = { ...sheet.client, appendRows: async () => {
      attempts++; throw new SheetsError("request_failed", "unknown");
    } };
    const d = deps({ client, store });
    assert.equal((await result(await handleImportCommit(post(), d))).code, "needs_review");
    assert.equal((await result(await handleImportCommit(post(), d))).code, "needs_review");
    assert.equal(state, "needs_review");
    assert.equal(attempts, 1);
  });

  it("兩請求交錯：A 先讀、B 保留並完成、A 才保留；A 不使用 B 已占用的 ID", { timeout: 3000 }, async () => {
    const tables = emptyTables();
    const a = fakeSheet(tables);
    const b = fakeSheet(tables);
    const order: string[] = [];
    let signalA!: () => void;
    let releaseA!: () => void;
    const aRead = new Promise<void>((resolve) => { signalA = resolve; });
    const bDone = new Promise<void>((resolve) => { releaseA = resolve; });
    const aStore = fakeStore(undefined, { afterReserve: async () => {
      order.push("A initial read done"); signalA(); await bDone;
      order.push("A reserved after B commit");
    } });
    const pendingA = handleImportCommit(post(), deps({ client: a.client, store: aStore.store }));
    await aRead;
    // B 是另一個完整請求，經由正式 handler 寫入，不是直接修改 mock 回傳計畫。
    const bRows = washTable({ headers: ["廠商", "聯絡", "日期", "狀態", "活動", "負責人"],
      rows: [["另一家廠商", "other@example.invalid", "2025/3/1", "已合作", "2025 迎新", "小明"]] }, mapping).rows;
    const bChoices = { ...choices, actions: { [bRows[0].rowNumber]: "confirm" } };
    const completedB = await result(await handleImportCommit(post(body({
      batchId: "IMP-20261204-153001", rows: bRows, choices: bChoices,
    })), deps({ client: b.client })));
    assert.equal(completedB.status, 200);
    order.push("B committed"); releaseA();
    const stoppedA = await result(await pendingA);
    assert.equal(stoppedA.code, "needs_review");
    assert.deepEqual(order, ["A initial read done", "B committed", "A reserved after B commit"]);
    assert.deepEqual(a.writes, []);
    assert.deepEqual(b.writes, ["events", "vendors", "records", "staging"]);
    assert.equal(aStore.log.at(-1), "review prewrite_plan_changed");
  });

  for (const key of ["vendors", "events", "records"] as const) {
    it(`保留期間 ${key} 的 ID 被占用／資料改變：整批零寫入且保留待核對`, async () => {
      const tables = emptyTables();
      const sheet = fakeSheet(tables);
      const { store, log } = fakeStore(undefined, { afterReserve: () => {
        if (key === "vendors") tables.vendors.push(VENDOR_COLUMNS.map((c) =>
          c === "廠商ID" ? "V-0001" : c === "廠商名稱" ? "全家" : ""));
        if (key === "events") tables.events.push(EVENT_COLUMNS.map((c) =>
          c === "活動ID" ? "E-0001" : c === "活動名稱" ? "另一個活動" : ""));
        if (key === "records") tables.records.push(RECORD_COLUMNS.map((c) =>
          c === "往來ID" ? "R-0001" : c === "廠商ID" ? "V-0001" : c === "活動ID" ? "E-0001" : ""));
      } });
      const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
      assert.equal(res.code, "needs_review");
      assert.deepEqual(sheet.writes, []);
      assert.equal(log.at(-1), "review prewrite_plan_changed");
      assert.ok(!log.includes("complete"));
    });
  }

  it("更新目標保留後由第 3 列移到第 4 列：不覆寫原第 3 列", async () => {
    const tables = emptyTables();
    tables.vendors.push(VENDOR_COLUMNS.map((c) => ({ 廠商ID: "V-0007", 廠商名稱: "全家", Email: "old@example.invalid" } as Record<string, string>)[c] ?? ""));
    const context = { vendors: [{ id: "V-0007", name: "全家", email: "old@example.invalid", contactMethod: null,
      contactInfo: "", contactPerson: null, otherChannels: null, stopContact: false }], events: [], records: [],
      batch: { batchId: BATCH, sourceName: "old.xlsx", createdAt: "", createdBy: "" } };
    const unit = [...reviewImport(rows, choices, context).units.values()].find((item) => item.candidates.length > 0)!;
    const matched: ImportChoices = { ...choices, vendorMatch: { [unit.key]: "V-0007" },
      fieldChoices: { [unit.key]: { Email: "family@example.com" } } };
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore(undefined, { afterReserve: () => { tables.vendors.splice(2, 0, []); } });
    const res = await result(await handleImportCommit(post(body({ choices: matched })), deps({ client: sheet.client, store })));
    assert.equal(res.code, "needs_review");
    assert.deepEqual(sheet.writes, []);
    assert.deepEqual(tables.vendors[2], []);
    assert.equal(tables.vendors[3][VENDOR_COLUMNS.indexOf("Email")], "old@example.invalid");
    assert.equal(log.at(-1), "review prewrite_plan_changed");
  });

  for (const failure of ["read", "schema", "missing_id", "binding", "unbound", "role", "club", "session", "identity"] as const) {
    it(`保留後 ${failure} 失敗：零 append／update，不洩漏資料、不釋放保留`, async () => {
      const tables = emptyTables();
      const sheet = fakeSheet(tables);
      let reserved = false;
      const { store, log } = fakeStore(undefined, { afterReserve: () => {
        reserved = true;
        if (failure === "schema") tables.records[0].push("不可信欄位");
        if (failure === "missing_id") tables.vendors.push(["", "private vendor"]);
      } });
      const client: ImportWriteClient = { ...sheet.client, readValues: async (range) => {
        if (reserved && failure === "read") throw new Error("private google response");
        return sheet.client.readValues(range);
      } };
      const res = await result(await handleImportCommit(post(), deps({ store,
        getUser: async () => !reserved ? LEAD : failure === "session" ? null : {
          ...LEAD, role: failure === "role" ? "member" : "pr_lead",
          clubId: failure === "club" ? "another-club" : CLUB, id: failure === "identity" ? "another-user" : LEAD.id,
        },
        openSheet: async (user) => {
          assert.equal(user.clubId, CLUB);
          if (reserved && failure === "unbound") return { status: "no_spreadsheet" };
          return { status: "ok", client, spreadsheetId: reserved && failure === "binding" ? "another-sheet" : SHEET };
        },
      })));
      assert.equal(res.code, "needs_review");
      assert.deepEqual(sheet.writes, []);
      assert.ok(log.at(-1)?.startsWith("review prewrite_"));
      assert.ok(!JSON.stringify([res, logs]).includes("private"));
    });
  }

  it("保留後重驗的 client 才能寫入；前端 clubId／spreadsheetId 不被採用", async () => {
    const tables = emptyTables();
    const first = fakeSheet(tables);
    const second = fakeSheet(tables);
    let opened = 0;
    const d = deps({ openSheet: async (user) => {
      assert.equal(user.clubId, CLUB);
      return { status: "ok", spreadsheetId: SHEET, client: ++opened === 1 ? first.client : second.client };
    } });
    const res = await result(await handleImportCommit(post(body({ clubId: "attacker-club", spreadsheetId: "attacker-sheet" })), d));
    assert.equal(res.status, 200);
    assert.deepEqual(first.writes, []);
    assert.deepEqual(second.writes, ["events", "vendors", "records", "staging"]);
  });

  it("重驗失敗且 needs_review 保存失敗：仍零寫入、不假裝完成或解除批次", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore(undefined, { afterReserve: () => { tables.vendors.push(["V-0001", "changed"]); }, failReview: true });
    const res = await result(await handleImportCommit(post(), deps({ client: sheet.client, store })));
    assert.equal(res.code, "needs_review");
    assert.deepEqual(sheet.writes, []);
    assert.equal(log.length, 1);
  });

  it("寫入結果 unknown 後，第二請求被持久化待核對擋住，不再次 append", async () => {
    const sheet = fakeSheet(emptyTables());
    let state: "open" | "in_progress" | "needs_review" = "open";
    let attempts = 0;
    const store: BatchStore = { reserve: async () => {
      if (state !== "open") return { status: "busy", batchId: BATCH, batchStatus: state };
      state = "in_progress"; return { status: "reserved", id: "offline-batch" };
    }, advance: async () => {}, complete: async () => assert.fail("不能完成 unknown"),
    markNeedsReview: async () => { state = "needs_review"; } };
    const client: ImportWriteClient = { ...sheet.client, appendRows: async () => {
      attempts++; throw new SheetsError("request_failed", "unknown");
    } };
    const d = deps({ client, store });
    assert.equal((await result(await handleImportCommit(post(), d))).code, "needs_review");
    assert.equal((await result(await handleImportCommit(post(), d))).code, "needs_review");
    assert.equal(state, "needs_review");
    assert.equal(attempts, 1);
  });
});
