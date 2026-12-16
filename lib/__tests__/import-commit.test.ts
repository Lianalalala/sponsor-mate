// 匯入舊資料「寫入」（lib/import/commit.ts，D-041）。試算表、資料庫、登入全部用假的，不連 Google、不呼叫 AI。

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import type { CurrentUser } from "../current-member.ts";
import type { ImportBatchStep } from "../db/index.ts";
import type { BatchReservation, BatchStore, ReserveInput } from "../import/batch-store.ts";
import { prepareSource } from "../import/classify.ts";
import { rawKeys, type ColumnTarget, type SourceMap } from "../import/column-map.ts";
import { importProblem } from "../import/client-result.ts";
import { columnLetter, handleImportCommit, type CommitDeps, type ImportWriteClient } from "../import/commit.ts";
import { washVendorRow } from "../import/vendor-row.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsError, type SheetCell } from "../sheets/transport.ts";
import { STAGING_COLUMNS } from "../washing/staging.ts";
import { EVENT_COLUMNS, RECORD_COLUMNS, VENDOR_COLUMNS } from "../washing/write-plan.ts";

const BASE = "http://localhost:3000";
const CLUB = "11111111-1111-4111-8111-111111111111";
const SHEET = "fakeSheet_DO_NOT_LEAK";
const BATCH = "IMP-20261213-153000";
const LEAD: CurrentUser = { id: "user-lead", email: "lead@example.com", name: "Lead", clubId: CLUB, role: "pr_lead" };

const HEADERS = ["廠商", "聯絡", "活動", "狀態", "日期"];
const TARGETS: ColumnTarget[] = ["廠商名稱", "混合聯絡", "舊活動", "舊狀態", "舊日期"];
const keys = rawKeys(HEADERS);
const MAP: SourceMap = { source: "old.xlsx", keys, targets: TARGETS };
const RAW_ROWS = [
  ["全家", "family@example.com", "2025 迎新", "已合作", "2025/3/1"],
  ["萊爾富", "hilife@example.com；LINE：@hilife", "2025 迎新", "不要再聯絡", "2025/3/2"],
  ["青丘烘焙", "hello@example.com", "迎新晚會", "願意談", "2025/9/8"],
  ["青丘烘焙", "hello@example.com", "運動會", "已談過", "2025/10/1"],
  ["", "nobody@example.com", "", "", ""],
  ["全家", "family@example.com", "2025 迎新", "已合作", "2025/3/1"], // 完全相同，自動去除
];

function washed() {
  const prepared = prepareSource(MAP.source, keys, RAW_ROWS);
  const targets = Object.fromEntries(keys.map((k, i) => [k, TARGETS[i]]));
  const rows = prepared.rows.map((row) => {
    const c = washVendorRow(row, targets, null);
    return { ...row, ai: { contactMethod: c.contactMethod, contactInfo: c.contactInfo, contactPerson: c.contactPerson, otherChannels: c.otherChannels } };
  });
  return { rows, exactDuplicates: prepared.exactDuplicates };
}

const uploadBody = (patch: Record<string, unknown> = {}) => {
  const { rows, exactDuplicates } = washed();
  return { mode: "upload", batchId: BATCH, sources: [MAP], rows, failed: [], exactDuplicates, ...patch };
};

// ---------- 假的試算表 ----------

type Key = "vendors" | "events" | "records" | "staging";
type Tables = Record<Key, SheetCell[][]>;
const emptyTables = (): Tables => ({
  vendors: [[...VENDOR_COLUMNS], ["說明"]],
  events: [[...EVENT_COLUMNS], ["說明"]],
  records: [[...RECORD_COLUMNS], ["說明"]],
  staging: [[...STAGING_COLUMNS], ["說明"]],
});
const keyOf = (range: string) => (Object.entries(SHEET_NAMES).find(([, name]) => range.includes(name))?.[0] ?? "") as Key;
const letterIndex = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function fakeSheet(tables: Tables, failAt?: { step: "append_vendors" | "append_staging" | "update"; outcome: SheetsError["writeOutcome"] }) {
  const writes: string[] = [];
  const client: ImportWriteClient = {
    readValues: async (range) => tables[keyOf(range)].map((row) => [...row]),
    appendRows: async (range, newRows) => {
      const key = keyOf(range);
      if (failAt?.step === `append_${key}`) throw new SheetsError("request_failed", failAt.outcome);
      writes.push(`append ${key}`);
      tables[key].push(...newRows.map((row) => [...row]));
    },
    updateRanges: async (data) => {
      if (failAt?.step === "update") throw new SheetsError("request_failed", failAt.outcome);
      writes.push(`update ${keyOf(data[0].range)}`);
      for (const { range, values } of data) {
        const match = /!([A-Z]+)(\d+)$/.exec(range)!;
        const row = tables[keyOf(range)][Number(match[2]) - 1];
        row[letterIndex(match[1])] = values[0][0];
      }
    },
  };
  return { client, writes };
}

function fakeStore(reserveResult?: BatchReservation, options: {
  mappings?: Record<string, unknown>; failAdvance?: ImportBatchStep; reserveError?: Error; resumable?: string[];
} = {}) {
  const log: string[] = [];
  const reserved: ReserveInput[] = [];
  const completed: unknown[] = [];
  const store: BatchStore = {
    mappingsOf: async () => options.mappings ?? {},
    reserve: async (input) => {
      if (options.reserveError) throw options.reserveError;
      reserved.push(input);
      log.push(`reserve ${input.kind} ${input.rowCount}`);
      return reserveResult ?? { status: "reserved", id: "batch-1" };
    },
    advance: async (_id, step) => {
      if (options.failAdvance === step) throw new Error("db down");
      log.push(`advance ${step}`);
    },
    complete: async (_id, counts) => { completed.push(counts); log.push("complete"); },
    markNeedsReview: async (_id, reason) => { log.push(`review ${reason}`); },
    active: async () => null,
    resolve: async (_id, note) => { log.push(`resolve ${note}`); },
    isResumable: async (batchId) => (options.resumable ?? []).includes(batchId),
  };
  return { store, log, reserved, completed };
}

function deps(client: ImportWriteClient, store: BatchStore, overrides: Partial<CommitDeps> = {}): CommitDeps {
  return {
    baseUrl: BASE,
    getUser: async () => LEAD,
    openSheet: async () => ({ status: "ok", client, spreadsheetId: SHEET }),
    createStore: () => store,
    checkSchema: async () => [],
    now: () => new Date("2026-12-13T07:30:00.000Z"),
    ...overrides,
  };
}

const post = (payload: unknown, headers: Record<string, string> = { origin: BASE }) =>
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

const col = (column: (typeof STAGING_COLUMNS)[number]) => STAGING_COLUMNS.indexOf(column);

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

describe("匯入寫入：上傳（第 3 步）", () => {
  it("可確定的列寫進廠商名單、每一列在封存區留底；只寫廠商與封存區，不寫活動與往來紀錄", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const { store, log, reserved, completed } = fakeStore();
    const res = await result(await handleImportCommit(post(uploadBody()), deps(sheet.client, store)));
    assert.equal(res.status, 200);
    assert.deepEqual(sheet.writes, ["append vendors", "append staging"]);
    assert.deepEqual(log, ["reserve upload 5", "advance vendors_create", "advance vendors_update", "advance staging", "complete"]);
    assert.deepEqual(reserved[0].columnMapping, [MAP]);
    // M5：匯入紀錄只存檔名和結果數字
    assert.equal(reserved[0].sourceName, "old.xlsx");
    const counts = completed[0] as Record<string, number>;
    assert.deepEqual(Object.keys(counts).sort(), ["archivedRows", "totalRows", "vendorsCreated", "vendorsUpdated"]);
    assert.ok(Object.values(counts).every((n) => Number.isInteger(n)));
    assert.equal(tables.events.length, 2);
    assert.equal(tables.records.length, 2);
    assert.deepEqual(tables.vendors.slice(2).map((row) => row[1]), ["全家", "萊爾富"]);
    assert.equal(tables.staging.length - 2, 5);
    assert.deepEqual(res.summary, {
      totalRows: 6, vendorsCreated: 2, vendorsUpdated: 0, writtenRows: 2, noContact: 0, stopContact: 1,
      duplicateGroups: 1, duplicateRows: 2, failedRows: 0, noNameRows: 1, droppedRows: 0, exactDuplicates: 1,
    });
    const stop = tables.vendors.find((row) => row[1] === "萊爾富")!;
    assert.equal(stop[VENDOR_COLUMNS.indexOf("廠商主動要求停止聯絡")], "是");
    assert.match(String(stop[VENDOR_COLUMNS.indexOf("備註")]), /【舊資料】2025 迎新｜不要再聯絡｜2025-03-02/u);
    // 建立人、批次用伺服器的登入者與請求的批次編號
    assert.equal(tables.staging[2][col("建立人")], LEAD.email);
    assert.equal(tables.staging[2][col("暫存ID")], `${BATCH}-R2`);
  });

  it("不相信瀏覽器算好的欄位：停止聯絡、Email 由伺服器用原文重算", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const body = uploadBody();
    // 瀏覽器亂送：把 AI 欄位改成原文找不到的內容
    body.rows[1].ai = { contactMethod: "LINE", contactInfo: "@fake", contactPerson: "假的人", otherChannels: "捏造" };
    const res = await result(await handleImportCommit(post(body), deps(sheet.client, fakeStore().store)));
    assert.equal(res.status, 200);
    const row = tables.vendors.find((r) => r[1] === "萊爾富")!;
    assert.equal(row[VENDOR_COLUMNS.indexOf("聯絡窗口")], "");
    assert.equal(row[VENDOR_COLUMNS.indexOf("Email")], "hilife@example.com");
    assert.equal(row[VENDOR_COLUMNS.indexOf("主要聯絡方式")], "Email");
    assert.equal(row[VENDOR_COLUMNS.indexOf("廠商主動要求停止聯絡")], "是");
  });

  it("整理失敗的列只留原文在封存區（待處理、整理失敗）", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const failed = [{ id: "R9", rowNumber: 9, source: MAP.source, raw: { 廠商: "某店", 聯絡: "LINE @x" } }];
    const res = await result(await handleImportCommit(post(uploadBody({ failed })), deps(sheet.client, fakeStore().store)));
    assert.equal(res.status, 200);
    const row = tables.staging.find((r) => r[col("暫存ID")] === `${BATCH}-R9`)!;
    assert.equal(row[col("確認狀態")], "待處理");
    assert.equal(row[col("待確認原因")], "整理失敗");
    assert.equal(res.summary.failedRows, 1);
  });

  it("同一批再送：已經寫過就不會重複寫入", async () => {
    const sheet = fakeSheet(emptyTables());
    const res = await result(await handleImportCommit(post(uploadBody()), deps(sheet.client, fakeStore({ status: "already_done" }).store)));
    assert.equal(res.code, "already_done");
    assert.deepEqual(sheet.writes, []);
  });

  it("寫到一半失敗：標成等核對，不自動重寫", async () => {
    const sheet = fakeSheet(emptyTables(), { step: "append_staging", outcome: "unknown" });
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post(uploadBody()), deps(sheet.client, store)));
    assert.equal(res.status, 502);
    assert.equal(res.code, "needs_review");
    assert.ok(log.includes("review write_failed_staging_unknown"));
  });

  it("格式不對、超過 500 列、來源不同源：不寫入", async () => {
    const sheet = fakeSheet(emptyTables());
    const { store, log } = fakeStore();
    const bad = await result(await handleImportCommit(post(uploadBody({ sources: [{ ...MAP, targets: TARGETS.map(() => "封存") }] })), deps(sheet.client, store)));
    assert.equal(bad.code, "bad_request");
    const many = uploadBody();
    many.rows = Array.from({ length: 501 }, (_, i) => ({ ...many.rows[0], id: `R${i + 2}`, rowNumber: i + 2 }));
    assert.equal((await result(await handleImportCommit(post(many), deps(sheet.client, store)))).code, "bad_request");
    assert.equal((await result(await handleImportCommit(post(uploadBody(), { origin: "https://evil.example" }), deps(sheet.client, store)))).status, 403);
    assert.deepEqual(log, []);
    assert.deepEqual(sheet.writes, []);
  });

  it("保留後重讀時廠商名單變了：零寫入、標等核對", async () => {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore();
    let reads = 0;
    const client: ImportWriteClient = {
      ...sheet.client,
      readValues: async (range) => {
        if (keyOf(range) === "vendors" && ++reads === 2) {
          tables.vendors.push(VENDOR_COLUMNS.map((c) => (c === "廠商ID" ? "V-0001" : c === "廠商名稱" ? "全家" : "")));
        }
        return sheet.client.readValues(range);
      },
    };
    const res = await result(await handleImportCommit(post(uploadBody()), deps(client, store)));
    assert.equal(res.code, "needs_review");
    assert.ok(log.includes("review prewrite_plan_changed"));
    assert.deepEqual(sheet.writes, []);
  });
});

describe("匯入寫入：從舊資料封存區補寫", () => {
  async function afterUpload() {
    const tables = emptyTables();
    const sheet = fakeSheet(tables);
    await handleImportCommit(post(uploadBody()), deps(sheet.client, fakeStore().store));
    return { tables, mappings: { [BATCH]: [MAP] } };
  }

  it("疑似重複頁選合併：新增一家、封存區那兩列改成已寫入，不新增封存區列", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const signature = [`${BATCH}-R4`, `${BATCH}-R5`].sort().join(",") + ",|";
    const { store, log } = fakeStore(undefined, { mappings });
    const before = tables.staging.length;
    const res = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"], decisions: { [signature]: { kind: "merge" } },
    }), deps(sheet.client, store)));
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(tables.staging.length, before);
    assert.deepEqual(sheet.writes, ["append vendors", "update staging"]);
    assert.ok(log[0].startsWith("reserve staging 2"));
    const merged = tables.vendors.find((row) => row[1] === "青丘烘焙")!;
    assert.match(String(merged[VENDOR_COLUMNS.indexOf("備註")]), /迎新晚會｜願意談｜2025-09-08\n【舊資料】運動會｜已談過｜2025-10-01/u);
    const rows = tables.staging.filter((row) => String(row[col("暫存ID")]).endsWith("-R4") || String(row[col("暫存ID")]).endsWith("-R5"));
    assert.deepEqual(rows.map((row) => row[col("確認狀態")]), ["已寫入", "已寫入"]);
    assert.equal(rows[0][col("合併決定")], "同一廠商，往來紀錄都保留");
    assert.equal(res.summary.duplicateRows, 0);
    assert.equal(res.summary.writtenRows, 2);
  });

  it("決定的組在伺服器重算後不存在（資料變了）：不寫入", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const res = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"], decisions: { "不存在的組": { kind: "merge" } },
    }), deps(sheet.client, fakeStore(undefined, { mappings }).store)));
    assert.equal(res.code, "changed");
    assert.deepEqual(sheet.writes, []);
  });

  it("同名選不同廠商沒改名：回傳要改名的列，不寫入", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const signature = [`${BATCH}-R4`, `${BATCH}-R5`].sort().join(",") + ",|";
    const res = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"], decisions: { [signature]: { kind: "separate" } },
    }), deps(sheet.client, fakeStore(undefined, { mappings }).store)));
    assert.equal(res.code, "blocked");
    assert.equal(res.blockers[0].rowIds.length, 2);
    assert.deepEqual(sheet.writes, []);
  });

  // 12/16 下午回報：疑似重複全部決定後送出得到 400「資料格式不正確，或超過一次 500 列的上限」。
  // 原因：選「不同廠商」時把名稱清空（想要不匯入那列），解析請求時名稱必須 1～100 字，整個請求被當成格式錯誤。
  it("重現 400：不同廠商、名稱留空＝這列不匯入；另一列照常新增，驗算對得上", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const signature = [`${BATCH}-R4`, `${BATCH}-R5`].sort().join(",") + ",|";
    const res = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"],
      decisions: { [signature]: { kind: "separate", names: { [`${BATCH}-R5`]: "  " } } },
    }), deps(sheet.client, fakeStore(undefined, { mappings }).store)));
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(tables.vendors.filter((row) => row[1] === "青丘烘焙").length, 1);
    const status = (suffix: string) => tables.staging.find((row) => String(row[col("暫存ID")]).endsWith(suffix))!;
    assert.equal(status("-R4")[col("確認狀態")], "已寫入");
    assert.equal(status("-R5")[col("確認狀態")], "不匯入");
    assert.equal(status("-R5")[col("待確認原因")], "公關長選擇不匯入");
    assert.equal(res.summary.writtenRows, 1);
    assert.equal(res.summary.droppedRows, 1);
    assert.equal(res.summary.duplicateRows, 0);
  });

  it("不同廠商、全部名稱留空也可以：不新增廠商，封存區兩列都標不匯入", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const vendorsBefore = tables.vendors.length;
    const signature = [`${BATCH}-R4`, `${BATCH}-R5`].sort().join(",") + ",|";
    const res = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"],
      decisions: { [signature]: { kind: "separate", names: { [`${BATCH}-R4`]: "", [`${BATCH}-R5`]: "" } } },
    }), deps(sheet.client, fakeStore(undefined, { mappings }).store)));
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(tables.vendors.length, vendorsBefore);
    assert.deepEqual(sheet.writes, ["update staging"]);
    assert.equal(res.summary.droppedRows, 2);
    assert.equal(res.summary.vendorsCreated, 0);
  });

  it("格式不對時回傳具體原因（不再一律說「或超過 500 列」）", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore(undefined, { mappings });
    const signature = [`${BATCH}-R4`, `${BATCH}-R5`].sort().join(",") + ",|";
    const long = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"],
      decisions: { [signature]: { kind: "separate", names: { [`${BATCH}-R5`]: "名".repeat(301) } } },
    }), deps(sheet.client, store)));
    assert.equal(long.status, 400);
    assert.match(long.message, /最多 300 個字/u);
    assert.match(long.message, /決定都還在/u);
    const badBatch = await result(await handleImportCommit(post({ mode: "staging", batchId: "IMP-x", include: ["duplicate"] }), deps(sheet.client, store)));
    assert.match(badBatch.message, /批次編號/u);
    const many = uploadBody();
    many.rows = Array.from({ length: 501 }, (_, i) => ({ ...many.rows[0], id: `R${i + 2}`, rowNumber: i + 2 }));
    const tooMany = await result(await handleImportCommit(post(many), deps(sheet.client, store)));
    assert.match(tooMany.message, /這一批有 501 列/u);
    assert.deepEqual(log, []);
    assert.deepEqual(sheet.writes, []);
  });

  it("舊版匯入留下的列：用封存區的欄位重新分類，寫進廠商名單（不呼叫 AI）", async () => {
    const tables = emptyTables();
    const legacy = (id: string, name: string, email: string) => STAGING_COLUMNS.map((column) => ({
      暫存ID: id, 匯入批次: "IMP-20261213-090000", 來源檔名: "old.xlsx", 原始列號: 3, 廠商名稱: name,
      主要聯絡方式: "Email", Email: email, 原始資料: "{}", 待確認原因: "舊狀態不能直接採用", 確認狀態: "待處理",
      聯絡狀態候選: "已回覆・待處理", 舊活動標籤: "系迎新", 廠商停止聯絡: "否",
    } as Record<string, string | number>)[column] ?? "");
    tables.staging.push(legacy("IMP-20261213-090000-3", "紙舟印刷", "printing@example.com"));
    tables.staging.push(legacy("IMP-20261213-090000-4", "", "x@example.com"));
    const sheet = fakeSheet(tables);
    const res = await result(await handleImportCommit(post({ mode: "staging", batchId: "IMP-20261213-170000", include: ["legacy"] }),
      deps(sheet.client, fakeStore().store)));
    assert.equal(res.status, 200);
    assert.equal(tables.vendors[2][1], "紙舟印刷");
    assert.equal(tables.staging[2][col("確認狀態")], "已寫入");
    assert.equal(tables.staging[3][col("確認狀態")], "不匯入");
    assert.equal(res.summary.noNameRows, 1);
  });

  it("只處理指定批次：別批的疑似重複不動", async () => {
    const { tables, mappings } = await afterUpload();
    const sheet = fakeSheet(tables);
    const { store, log } = fakeStore(undefined, { mappings });
    const res = await result(await handleImportCommit(post({
      mode: "staging", batchId: "IMP-20261213-160000", include: ["duplicate"], batchIds: ["IMP-20261213-100000"],
    }), deps(sheet.client, store)));
    assert.equal(res.code, "nothing");
    assert.deepEqual(log, []);
  });

  it("沒有待處理的列：不登記批次", async () => {
    const sheet = fakeSheet(emptyTables());
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post({ mode: "staging", batchId: "IMP-20261213-170000", include: ["legacy"] }), deps(sheet.client, store)));
    assert.equal(res.code, "nothing");
    assert.deepEqual(log, []);
  });
});

describe("匯入寫入：12/16 卡住的根本原因與防護（GOAL-FIX F1）", () => {
  it("重現：資料庫少了 source_name 欄位，保留批次的 INSERT 失敗 → 回傳「還沒寫入」的明確錯誤，前端不再顯示需要核對", async () => {
    const sheet = fakeSheet(emptyTables());
    const missingColumn = Object.assign(new Error('column "source_name" of relation "import_batch" does not exist'), { code: "42703" });
    const { store, log } = fakeStore(undefined, { reserveError: missingColumn });
    const res = await result(await handleImportCommit(post(uploadBody()), deps(sheet.client, store)));
    assert.equal(res.code, "reserve_failed");
    assert.match(res.message, /還沒有寫入/);
    assert.deepEqual(sheet.writes, []);
    assert.ok(!log.some((line) => line.startsWith("review")));
    assert.ok(!JSON.stringify(logs).includes("source_name"), "紀錄不含資料庫原文");
    const problem = importProblem(res, res.status, true);
    assert.equal(problem.kind, "error");
    assert.ok(!problem.message.includes("核對"));
  });

  it("缺 migration：在讀表、保留批次之前就擋下，回傳清楚的設定錯誤", async () => {
    const sheet = fakeSheet(emptyTables());
    let reads = 0;
    const client: ImportWriteClient = { ...sheet.client, readValues: async (range) => { reads++; return sheet.client.readValues(range); } };
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post(uploadBody()),
      deps(client, store, { checkSchema: async () => ["import_batch.source_name", "import_batch.result_counts"] })));
    assert.equal(res.status, 503);
    assert.equal(res.code, "schema_outdated");
    assert.match(res.message, /npm run db:migrate -- --apply/);
    assert.deepEqual(log, [], "沒有保留批次");
    assert.equal(reads, 0, "沒有讀表");
    assert.equal(importProblem(res, res.status, true).kind, "error");
  });

  it("補寫剩下的：中斷那批已經新增的同名廠商不重複寫，驗算仍對得上", async () => {
    const OLD = "IMP-20261213-140000";
    const tables = emptyTables();
    tables.vendors.push(VENDOR_COLUMNS.map((c) => (c === "廠商ID" ? "V-0001" : c === "廠商名稱" ? "全家" : c === "資料來源" ? `Excel 匯入｜${OLD}` : "")));
    const sheet = fakeSheet(tables);
    const { store } = fakeStore(undefined, { resumable: [OLD] });
    const res = await result(await handleImportCommit(post(uploadBody({ resumeOf: OLD })), deps(sheet.client, store)));
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(res.skippedExisting, 1);
    assert.deepEqual(tables.vendors.slice(2).map((row) => row[1]), ["全家", "萊爾富"], "全家沒有再寫一次");
  });

  it("補寫剩下的：那一批沒有核對過就不寫入", async () => {
    const sheet = fakeSheet(emptyTables());
    const { store, log } = fakeStore();
    const res = await result(await handleImportCommit(post(uploadBody({ resumeOf: "IMP-20261213-140000" })), deps(sheet.client, store)));
    assert.equal(res.code, "changed");
    assert.deepEqual(log, []);
    assert.deepEqual(sheet.writes, []);
  });
});

describe("欄位字母", () => {
  it("封存區超過 26 欄", () => {
    assert.deepEqual([0, 25, 26, 34].map(columnLetter), ["A", "Z", "AA", "AI"]);
  });
});
