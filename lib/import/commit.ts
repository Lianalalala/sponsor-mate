// 匯入舊資料的「照計畫寫入」：POST /api/import/commit。只能在伺服器端 import。
//
//   1. 檢查來源、登入、公關長
//   2. 讀社團試算表①②③的最新內容，用同一套規則（reviewImport）重算寫入計畫，不相信瀏覽器算的結果
//   3. 公關長確認的列，重算後如果被擋住（例如有人剛加了同名廠商）→ 整批不寫，請重新確認（12/4 定案）
//   4. 在 Neon 登記這一批（同一批只寫一次、同一社團同時只寫一批）
//   5. 保留後重查身分、Sheet binding 與①②③；資料／列號／計畫改變就零寫入、保留等核對
//   6. 依序寫 ②活動 → ①新增廠商 → ①更新廠商 → ③往來紀錄 → ⑤留底，每寫好一步就記下來
//   7. 寫到一半或結果不明 → 標成等核對，不自動重寫（「繼續寫入」之後再做）
//
// 回應只含固定代碼、訊息和列號，不含 token、試算表 ID 或儲存格內容；紀錄只記代碼。

import type { CurrentUser } from "../current-member.ts";
import type { ImportBatchStep } from "../db/index.ts";
import { ExistingSheetError, readExistingSheets, type ExistingReadClient } from "../sheets/existing-read.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsError, type SheetCell } from "../sheets/transport.ts";
import type { WashedRow } from "../washing/pipeline.ts";
import {
  EVENT_COLUMNS,
  RECORD_COLUMNS,
  reviewImport,
  VENDOR_COLUMNS,
  type ImportChoices,
  type ImportReview,
} from "../washing/write-plan.ts";
import type { BatchStore } from "./batch-store.ts";

export const MAX_IMPORT_ROWS = 500;

export interface ImportWriteClient extends ExistingReadClient {
  appendRows(range: string, rows: readonly (readonly SheetCell[])[]): Promise<unknown>;
  updateRanges(data: readonly { range: string; values: readonly (readonly SheetCell[])[] }[]): Promise<unknown>;
}

export interface CommitDeps {
  /** 網站的正式網址（BETTER_AUTH_URL），用來檢查請求來源 */
  baseUrl: string;
  getUser(headers: Headers): Promise<CurrentUser | null>;
  /** 試算表 ID 由伺服器從資料庫查，不接受前端指定 */
  openSheet(user: CurrentUser & { clubId: string }): Promise<
    { status: "ok"; client: ImportWriteClient; spreadsheetId: string } | { status: "no_spreadsheet" | "not_configured" }
  >;
  createStore(userId: string, clubId: string): BatchStore;
  now(): Date;
}

export type CommitErrorCode =
  | "bad_request" | "not_signed_in" | "forbidden" | "not_configured" | "no_spreadsheet"
  | "sheet_unreadable" | "changed" | "already_done" | "busy" | "needs_review";

export interface CommitCounts {
  events: number;
  vendorsCreated: number;
  vendorsUpdated: number;
  records: number;
  staging: number;
}

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, code: CommitErrorCode, message: string, rows?: number[]) =>
  json({ ok: false, code, message, ...(rows ? { rows } : {}) }, status);

const NEEDS_REVIEW_MESSAGE =
  "寫入社團資料庫時中斷，可能只寫進一部分。系統已暫停這個社團的匯入，請不要手動修改試算表，並聯絡專案開發者核對。";

function isSameOrigin(request: Request, baseUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(baseUrl).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface CommitInput {
  batchId: string;
  sourceName: string;
  rows: WashedRow[];
  choices: ImportChoices;
}

/** 只檢查形狀和上限；內容的對錯由 reviewImport 判斷 */
function parseInput(body: unknown): CommitInput | null {
  if (!record(body)) return null;
  const { batchId, sourceName, rows, choices } = body;
  if (typeof batchId !== "string" || !/^IMP-[0-9]{8}-[0-9]{6}$/.test(batchId)) return null;
  if (typeof sourceName !== "string" || sourceName.trim() === "" || sourceName.length > 200 ||
    /[\p{Cc}\u2028\u2029]/u.test(sourceName)) return null;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_IMPORT_ROWS) return null;
  const numbers = new Set<number>();
  for (const row of rows) {
    if (!record(row) || !Number.isInteger(row.rowNumber) || numbers.has(row.rowNumber as number)) return null;
    numbers.add(row.rowNumber as number);
  }
  if (!record(choices)) return null;
  const keys = ["actions", "eventByLabel", "eventByRow", "mergeDecisions", "keepRow", "vendorMatch", "fieldChoices"] as const;
  if (!keys.every((key) => record(choices[key]))) return null;
  return { batchId, sourceName: sourceName.trim(), rows: rows as WashedRow[], choices: choices as unknown as ImportChoices };
}

const columnLetter = (index: number) => String.fromCharCode(65 + index); // ①最多 16 欄，A～P
const ordered = <C extends string>(columns: readonly C[], row: Record<C, string | number>): SheetCell[] =>
  columns.map((column) => row[column]);

/** ①更新既有廠商：每個要改的欄位一個儲存格；找不到那一列就回傳 null（試算表變了） */
function vendorUpdateRanges(review: ImportReview, vendorRows: Record<string, number>) {
  const ranges: { range: string; values: SheetCell[][] }[] = [];
  for (const update of review.plan.vendors.update) {
    const rowNumber = vendorRows[update.vendorId];
    if (!rowNumber) return null;
    for (const [column, value] of Object.entries(update.changes)) {
      const index = VENDOR_COLUMNS.indexOf(column as (typeof VENDOR_COLUMNS)[number]);
      if (index === -1 || value === undefined) continue;
      ranges.push({ range: `'${SHEET_NAMES.vendors}'!${columnLetter(index)}${rowNumber}`, values: [[value]] });
    }
  }
  return ranges;
}

export async function handleImportCommit(request: Request, deps: CommitDeps): Promise<Response> {
  if (!isSameOrigin(request, deps.baseUrl)) return fail(403, "bad_request", "這次的請求無效，請重新整理頁面再試。");

  const user = await deps.getUser(request.headers);
  if (!user) return fail(401, "not_signed_in", "請先登入。");
  if (user.role !== "pr_lead" || !user.clubId) return fail(403, "forbidden", "只有公關長可以匯入舊資料。");
  const clubUser = { ...user, clubId: user.clubId };

  let input: CommitInput | null = null;
  try {
    input = parseInput(await request.json());
  } catch { /* 不是 JSON */ }
  if (!input) {
    return fail(400, "bad_request", `資料格式不正確，或超過一次 ${MAX_IMPORT_ROWS} 列的上限，請重新整理頁面再試。`);
  }

  const sheet = await deps.openSheet(clubUser);
  if (sheet.status !== "ok") {
    return sheet.status === "no_spreadsheet"
      ? fail(409, "no_spreadsheet", "還沒有社團資料庫，請先回首頁建立。")
      : fail(503, "not_configured", "匯入功能還沒設定好，請聯絡專案開發者。");
  }
  const { spreadsheetId } = sheet;
  let client = sheet.client;

  // 2. 用試算表的最新內容重算
  let existing;
  try {
    existing = await readExistingSheets(client);
  } catch (error) {
    if (error instanceof ExistingSheetError) return fail(409, "sheet_unreadable", error.message);
    console.error("import commit: 讀取社團試算表失敗", error instanceof SheetsError ? error.code : "unknown");
    return fail(502, "sheet_unreadable", "暫時讀不到社團資料庫，這批還沒有寫入，請稍後再試。");
  }
  const createdAt = deps.now().toISOString();
  let review: ImportReview;
  try {
    review = reviewImport(input.rows, input.choices, {
      vendors: existing.vendors,
      events: existing.events,
      records: existing.records,
      batch: { batchId: input.batchId, sourceName: input.sourceName, createdAt, createdBy: user.email },
    });
  } catch {
    return fail(400, "bad_request", "資料格式不正確，請重新整理頁面再試。");
  }

  // 3. 確認的列重算後被擋住 → 整批不寫
  const changed = [...review.rows.values()]
    .filter((row) => row.action === "confirm" && !row.writable)
    .map((row) => row.rowNumber);
  let updates = vendorUpdateRanges(review, existing.vendorRows);
  if (changed.length > 0 || updates === null) {
    return fail(409, "changed",
      "社團資料庫在你確認之後有變動，有些確認的列現在需要重新處理。這批還沒有寫入，請重新整理頁面、重新確認後再寫入。",
      changed);
  }
  if (review.plan.staging.update.length > 0) {
    // 從⑤讀回待處理列的功能還沒做；正常操作不會走到這裡
    return fail(400, "bad_request", "目前還不支援重新處理暫存的資料。");
  }

  // 4. 登記這一批
  const store = deps.createStore(user.id, clubUser.clubId);
  const reservation = await store.reserve({ batchId: input.batchId, spreadsheetId, rowCount: input.rows.length });
  if (reservation.status === "already_done") return fail(409, "already_done", "這批資料已經寫入過了，不會重複寫入。");
  if (reservation.status === "sheet_changed") {
    return fail(409, "changed", "社團資料庫剛剛被換過，這批還沒有寫入，請重新整理頁面。");
  }
  if (reservation.status === "busy") {
    return reservation.batchStatus === "in_progress"
      ? fail(409, "busy", "有另一批資料正在寫入，請等它完成後重新整理頁面。")
      : fail(409, "needs_review", "上一批匯入還在等開發者核對，核對完成前不能再匯入，請聯絡專案開發者。");
  }
  const batchRowId = reservation.id;

  async function stopBeforeWrite(reason: string): Promise<Response> {
    // 沒有安全取消契約：不能釋放保留。即使待核對保存失敗，in_progress 仍阻擋後續匯入。
    try { await store.markNeedsReview(batchRowId, reason); }
    catch { console.error("import commit: 寫入前核對狀態未保存"); }
    return fail(409, "needs_review", "批次保留後的資料或權限無法確認，這批尚未寫入。請勿重送，請聯絡專案開發者核對保留批次。");
  }

  // 保留前的讀取可能早於另一批已完成的寫入；不能沿用舊 ID、列號或計畫。
  // 這不是 Neon／Sheets 分散式交易，重驗後的外部人工修改仍須另外管制。
  try {
    const current = await deps.getUser(request.headers);
    if (!current || current.id !== user.id || current.email !== user.email ||
      current.role !== "pr_lead" || current.clubId !== clubUser.clubId) {
      return stopBeforeWrite("prewrite_access_changed");
    }
    const freshSheet = await deps.openSheet({ ...current, clubId: clubUser.clubId });
    if (freshSheet.status !== "ok" || freshSheet.spreadsheetId !== spreadsheetId) {
      return stopBeforeWrite("prewrite_binding_changed");
    }
    const fresh = await readExistingSheets(freshSheet.client);
    const freshReview = reviewImport(input.rows, input.choices, {
      vendors: fresh.vendors, events: fresh.events, records: fresh.records,
      batch: { batchId: input.batchId, sourceName: input.sourceName, createdAt, createdBy: user.email },
    });
    const freshUpdates = vendorUpdateRanges(freshReview, fresh.vendorRows);
    // reader 保留實際廠商列號；比較完整 planner 輸入及重算結果，不把變更默默當成新確認。
    if (JSON.stringify(fresh) !== JSON.stringify(existing) || freshUpdates === null ||
      JSON.stringify(freshReview.plan) !== JSON.stringify(review.plan) ||
      JSON.stringify(freshUpdates) !== JSON.stringify(updates) ||
      [...freshReview.rows.values()].some((row) => row.action === "confirm" && !row.writable)) {
      return stopBeforeWrite("prewrite_plan_changed");
    }
    client = freshSheet.client;
    review = freshReview;
    updates = freshUpdates;
  } catch {
    return stopBeforeWrite("prewrite_revalidation_failed");
  }

  // 6. 只用保留後重驗的計畫與 client；每一步寫好才記下來
  const { plan } = review;
  const steps: { step: ImportBatchStep; write: () => Promise<unknown> | null }[] = [
    { step: "events", write: () => plan.events.create.length === 0 ? null
      : client.appendRows(`'${SHEET_NAMES.events}'`, plan.events.create.map((row) => ordered(EVENT_COLUMNS, row))) },
    { step: "vendors_create", write: () => plan.vendors.create.length === 0 ? null
      : client.appendRows(`'${SHEET_NAMES.vendors}'`, plan.vendors.create.map((row) => ordered(VENDOR_COLUMNS, row))) },
    { step: "vendors_update", write: () => updates.length === 0 ? null : client.updateRanges(updates) },
    { step: "records", write: () => plan.records.create.length === 0 ? null
      : client.appendRows(`'${SHEET_NAMES.records}'`, plan.records.create.map((row) => ordered(RECORD_COLUMNS, row))) },
    { step: "staging", write: () => client.appendRows(`'${SHEET_NAMES.staging}'`, plan.staging.append) },
  ];

  async function stop(reason: string): Promise<Response> {
    console.error("import commit: 寫入中斷，標成等核對", reason);
    try {
      await store.markNeedsReview(batchRowId, reason);
    } catch {
      // 連等核對都記不下來：這批仍是「寫入中」，一樣會擋住同社團再匯入，由開發者處理
      console.error("import commit: 等核對也沒記下來");
    }
    return fail(502, "needs_review", NEEDS_REVIEW_MESSAGE);
  }

  for (const { step, write } of steps) {
    try {
      await write();
    } catch (error) {
      return stop(`write_failed_${step}${error instanceof SheetsError && error.writeOutcome === "unknown" ? "_unknown" : ""}`);
    }
    try {
      await store.advance(batchRowId, step);
    } catch {
      return stop(`progress_unrecorded_${step}`);
    }
  }
  try {
    await store.complete(batchRowId);
  } catch {
    return stop("complete_unrecorded");
  }

  const counts: CommitCounts = {
    events: plan.events.create.length,
    vendorsCreated: plan.vendors.create.length,
    vendorsUpdated: plan.vendors.update.length,
    records: plan.records.create.length,
    staging: plan.staging.append.length,
  };
  return json({ ok: true, counts }, 200);
}
