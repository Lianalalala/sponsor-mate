// 匯入舊資料的「寫入」：POST /api/import/commit（D-041）。只能在伺服器端 import。
//
// 兩種模式：
//   upload   第 3 步整理完：可確定的列寫進廠商名單，每一列都在舊資料封存區留底
//   staging  從封存區補寫：疑似重複頁的決定（include: duplicate），或重新分類舊版匯入、重新整理失敗的列
//            （include: legacy、failed）。資料來源是封存區的「待處理」列，不是瀏覽器送來的內容
//
// 流程：
//   1. 檢查來源、登入、公關長
//   2. 讀試算表最新的廠商名單（和封存區），用同一套規則重算寫入計畫，不相信瀏覽器算的結果
//   3. 驗算（寫入列＋留在封存區的列＋去除的重複列＝總列數）對不上就不寫
//   4. 在 Neon 登記這一批（同一批只寫一次、同一社團同時只寫一批）
//   5. 保留後重查身分、試算表綁定和資料；有變動就零寫入、保留等核對
//   6. 依序寫 廠商新增 → 廠商更新 → 封存區，每寫好一步就記下來；寫到一半或結果不明就標等核對，不自動重寫
//
// 只寫廠商名單和封存區，不寫活動紀錄、往來紀錄。
// 回應只含固定代碼、訊息和統計，不含 token、試算表 ID 或儲存格內容；紀錄只記代碼。

import type { CurrentUser } from "../current-member.ts";
import type { ImportBatchStep } from "../db/index.ts";
import { ExistingSheetError, readExistingSheets, type ExistingReadClient, type ExistingSheetData } from "../sheets/existing-read.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { describeSheetsError, SheetsError, type SheetCell } from "../sheets/transport.ts";
import { isContactMethod } from "../washing/contact.ts";
import { STAGING_COLUMNS } from "../washing/staging.ts";
import { VENDOR_COLUMNS, type SheetRow, type VendorColumn } from "../washing/write-plan.ts";
import type { BatchStore } from "./batch-store.ts";
import { MERGE_FIELDS, type ImportExistingVendor } from "./classify.ts";
import { MAX_NAME_LENGTH } from "./duplicate-actions.ts";
import { vendorNameKey } from "../washing/duplicates.ts";
import { importSourceLabel } from "../washing/write-plan.ts";
import { SCHEMA_OUTDATED_MESSAGE } from "./schema-check.ts";
import { isValidSourceMap, type SourceMap } from "./column-map.ts";
import { resultCountsOf, sourceNameOf } from "./history.ts";
import { mapFor, readPending, type PendingData } from "./pending.ts";
import { candidateFromStaging, type PendingKind } from "./staging-row.ts";
import {
  combineSummaries,
  isBalanced,
  planDuplicates,
  planImport,
  type GroupBlocker,
  type GroupDecision,
  type ImportPlan,
  type ImportSummary,
} from "./vendor-plan.ts";
import { rewashWithAi, type AiFields, type SourceRow, type VendorCandidate } from "./vendor-row.ts";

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
  /** 缺少的資料庫欄位（lib/import/schema-check.ts）；缺了就在保留批次前擋下 */
  checkSchema(): Promise<string[]>;
  now(): Date;
}

export type CommitErrorCode =
  | "bad_request" | "not_signed_in" | "forbidden" | "not_configured" | "no_spreadsheet"
  | "sheet_unreadable" | "changed" | "blocked" | "mismatch" | "nothing" | "already_done" | "busy" | "needs_review"
  | "schema_outdated" | "reserve_failed";

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, code: CommitErrorCode, message: string, extra: Record<string, unknown> = {}) =>
  json({ ok: false, code, message, ...extra }, status);

const NEEDS_REVIEW_MESSAGE =
  "寫入社團資料庫時中斷了，資料可能只寫進一部分。系統先暫停匯入，避免同一份資料寫兩次。請按頁面上方的「核對這一批」，系統會重新讀社團資料庫，告訴你實際寫進去多少、下一步可以怎麼做。";

function isSameOrigin(request: Request, baseUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(baseUrl).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const shortText = (value: unknown, max = 2000): value is string => typeof value === "string" && value.length <= max;
const ROW_ID = /^[A-Za-z0-9_-]{1,80}$/;
const BATCH_ID = /^IMP-[0-9]{8}-[0-9]{6}$/;
/** 「不同廠商」改的名稱；空字串＝這列不匯入。上限跟舊表的名稱長度一致放寬到 300 字（舊表名稱可能超過 100 字） */
const NAME_TEXT = new RegExp(`^[^\\p{Cc}\\u2028\\u2029]{0,${MAX_NAME_LENGTH}}$`, "u");
const MAX_SIGNATURE_LENGTH = 50000;

/** 請求格式不對：message 會原樣回給畫面，所以只放固定文字和數字，不放儲存格內容 */
class BadInput extends Error {}
function bad(message: string): never {
  throw new BadInput(message);
}
const GENERIC_BAD_REQUEST = "資料格式不正確，請重新整理頁面再試。";

// ---------- 解析請求 ----------

interface UploadInput {
  mode: "upload";
  batchId: string;
  sources: SourceMap[];
  /** 瀏覽器整理好的列；伺服器只沿用 AI 拆出來的欄位，其他用原文重算 */
  rows: { row: SourceRow; ai: AiFields }[];
  failed: SourceRow[];
  exactDuplicates: number;
  /** 「補寫剩下的」：中斷的那一批（已用 verified_partial_resume 解除）；這批已寫入的同名廠商不重複寫 */
  resumeOf: string | null;
}

interface StagingInput {
  mode: "staging";
  batchId: string;
  include: Set<PendingKind>;
  decisions: Record<string, GroupDecision>;
  /** 重新整理「整理失敗」的列：暫存ID → AI 拆出來的欄位 */
  rewashed: Map<string, AiFields | null>;
  /** 只處理這幾批留下的列（剛上傳完的疑似重複頁）；空的＝全部 */
  batchIds: Set<string>;
}

function parseSourceRow(value: unknown, sources: Map<string, SourceMap>): SourceRow | null {
  if (!record(value) || typeof value.id !== "string" || !ROW_ID.test(value.id)) return null;
  if (!Number.isSafeInteger(value.rowNumber) || (value.rowNumber as number) < 1) return null;
  if (typeof value.source !== "string" || !record(value.raw)) return null;
  const map = sources.get(value.source);
  if (!map) return null;
  const keys = new Set(map.keys);
  const raw: Record<string, string> = {};
  for (const [key, cell] of Object.entries(value.raw)) {
    if (!keys.has(key) || !shortText(cell, 5000)) return null;
    raw[key] = cell;
  }
  return { id: value.id, rowNumber: value.rowNumber as number, source: value.source, raw };
}

function parseAiFields(value: unknown): AiFields | null | undefined {
  if (value === null) return null;
  if (!record(value)) return undefined;
  const { contactMethod, contactInfo, contactPerson, otherChannels } = value;
  if (contactMethod !== null && !(typeof contactMethod === "string" && isContactMethod(contactMethod))) return undefined;
  if (!shortText(contactInfo) || !shortText(contactPerson) || !shortText(otherChannels)) return undefined;
  return { contactMethod, contactInfo, contactPerson, otherChannels } as AiFields;
}

function parseDecision(value: unknown): GroupDecision | null {
  if (!record(value)) return null;
  if (value.kind === "skip") return { kind: "skip" };
  if (value.kind === "merge") {
    if (value.target !== undefined && !(typeof value.target === "string" && value.target.length <= 40)) return null;
    const fields: Partial<Record<(typeof MERGE_FIELDS)[number], string>> = {};
    if (value.fields !== undefined) {
      if (!record(value.fields)) return null;
      for (const [field, pick] of Object.entries(value.fields)) {
        if (!(MERGE_FIELDS as readonly string[]).includes(field) || !shortText(pick)) return null;
        fields[field as (typeof MERGE_FIELDS)[number]] = pick;
      }
    }
    return { kind: "merge", ...(typeof value.target === "string" ? { target: value.target } : {}), fields };
  }
  if (value.kind === "separate") {
    const names: Record<string, string> = {};
    if (value.names !== undefined) {
      if (!record(value.names)) return null;
      for (const [id, name] of Object.entries(value.names)) {
        if (!ROW_ID.test(id) || typeof name !== "string") return null;
        if (!NAME_TEXT.test(name.trim())) {
          bad(`「不同廠商」填的名稱最多 ${MAX_NAME_LENGTH} 個字，也不能有換行。請修改後再按寫入，已經選好的決定都還在。`);
        }
        names[id] = name.trim(); // 空字串＝這列不匯入
      }
    }
    return { kind: "separate", names };
  }
  return null;
}

/** 解析失敗回傳 null（測試、舊呼叫端用）；要知道原因用 parseCommitRequest */
export function parseCommitInput(body: unknown): UploadInput | StagingInput | null {
  const result = parseCommitRequest(body);
  return "input" in result ? result.input : null;
}

/** 解析請求；格式不對時回傳可以直接給畫面看的原因 */
export function parseCommitRequest(body: unknown): { input: UploadInput | StagingInput } | { error: string } {
  try {
    const input = parseBody(body);
    return input ? { input } : { error: GENERIC_BAD_REQUEST };
  } catch (error) {
    if (error instanceof BadInput) return { error: error.message };
    throw error;
  }
}

function parseBody(body: unknown): UploadInput | StagingInput | null {
  if (!record(body)) return null;
  if (typeof body.batchId !== "string" || !BATCH_ID.test(body.batchId)) bad("這次的批次編號不正確，請重新整理頁面再試。");
  if (body.mode === "upload") {
    if (!Array.isArray(body.sources) || body.sources.length === 0 || body.sources.length > 20) return null;
    if (!body.sources.every(isValidSourceMap)) return null;
    const sources = new Map((body.sources as SourceMap[]).map((map) => [map.source, map]));
    if (sources.size !== body.sources.length) return null;
    if (!Array.isArray(body.rows) || !Array.isArray(body.failed)) return null;
    if (!Number.isSafeInteger(body.exactDuplicates) || (body.exactDuplicates as number) < 0 || (body.exactDuplicates as number) > 100000) return null;
    if (body.resumeOf !== undefined && body.resumeOf !== null && !(typeof body.resumeOf === "string" && BATCH_ID.test(body.resumeOf))) return null;
    if (body.resumeOf === body.batchId) return null;
    const total = body.rows.length + body.failed.length;
    if (total === 0) bad("這一批沒有任何列，請重新整理頁面再試。");
    if (total > MAX_IMPORT_ROWS) bad(`一次最多寫入 ${MAX_IMPORT_ROWS} 列，這一批有 ${total} 列。請重新整理頁面再試。`);
    const ids = new Set<string>();
    const unique = (row: SourceRow) => !ids.has(`${row.source}\u0000${row.id}`) && ids.add(`${row.source}\u0000${row.id}`);
    const rows: UploadInput["rows"] = [];
    for (const item of body.rows) {
      const row = parseSourceRow(item, sources);
      const ai = record(item) ? parseAiFields(item.ai ?? null) : undefined;
      if (!row || ai === undefined || !unique(row)) return null;
      rows.push({ row, ai: ai ?? { contactMethod: null, contactInfo: "", contactPerson: "", otherChannels: "" } });
    }
    const failed: SourceRow[] = [];
    for (const item of body.failed) {
      const row = parseSourceRow(item, sources);
      if (!row || !unique(row)) return null;
      failed.push(row);
    }
    // 不同來源的列號可能一樣：代號加上來源序號，封存區的暫存ID 才不會重複
    const sourceIndex = new Map([...sources.keys()].map((source, i) => [source, i + 1]));
    const scoped = (row: SourceRow): SourceRow => ({ ...row, id: sources.size > 1 ? `S${sourceIndex.get(row.source)}-${row.id}` : row.id });
    return {
      mode: "upload",
      batchId: body.batchId,
      sources: [...sources.values()],
      rows: rows.map(({ row, ai }) => ({ row: scoped(row), ai })),
      failed: failed.map(scoped),
      exactDuplicates: body.exactDuplicates as number,
      resumeOf: typeof body.resumeOf === "string" ? body.resumeOf : null,
    };
  }
  if (body.mode === "staging") {
    const kinds: PendingKind[] = ["duplicate", "failed", "legacy"];
    if (!Array.isArray(body.include) || body.include.length === 0 || !body.include.every((k) => kinds.includes(k as PendingKind))) return null;
    const decisions: Record<string, GroupDecision> = {};
    if (body.decisions !== undefined) {
      if (!record(body.decisions)) return null;
      if (Object.keys(body.decisions).length > MAX_IMPORT_ROWS) bad(`疑似重複一次最多處理 ${MAX_IMPORT_ROWS} 組，請分次寫入。`);
      for (const [signature, value] of Object.entries(body.decisions)) {
        if (signature.length > MAX_SIGNATURE_LENGTH) bad("有一組疑似重複太大，請重新整理頁面再試；一直出現請聯絡專案開發者。");
        const decision = parseDecision(value);
        if (!decision) bad("疑似重複的決定格式不正確，請重新整理頁面再試。");
        decisions[signature] = decision!;
      }
    }
    const rewashed = new Map<string, AiFields | null>();
    if (body.rewashed !== undefined) {
      if (!Array.isArray(body.rewashed) || body.rewashed.length > MAX_IMPORT_ROWS) return null;
      for (const item of body.rewashed) {
        if (!record(item) || typeof item.stagingId !== "string" || !ROW_ID.test(item.stagingId) || rewashed.has(item.stagingId)) return null;
        const ai = parseAiFields(item.ai ?? null);
        if (ai === undefined) return null;
        rewashed.set(item.stagingId, ai);
      }
    }
    const batchIds = body.batchIds ?? [];
    if (!Array.isArray(batchIds) || batchIds.length > 20 || !batchIds.every((id) => typeof id === "string" && BATCH_ID.test(id))) return null;
    return {
      mode: "staging", batchId: body.batchId, include: new Set(body.include as PendingKind[]), decisions, rewashed,
      batchIds: new Set(batchIds as string[]),
    };
  }
  return null;
}

// ---------- 算寫入計畫 ----------

export function importVendors(data: ExistingSheetData): ImportExistingVendor[] {
  return data.vendors.map((vendor) => {
    const details = data.vendorDetails[vendor.id];
    return {
      ...vendor,
      phone: details?.phone ?? "",
      title: details?.title ?? "",
      industry: details?.industry ?? "",
      contactNote: details?.contactNote ?? "",
      notes: details?.notes ?? "",
    };
  });
}

/** 這一批新增的廠商，當成「已存在」給疑似重複頁的計畫用（算新 ID、檢查同名） */
function asExisting(row: SheetRow<VendorColumn>): ImportExistingVendor {
  const method = String(row.主要聯絡方式);
  return {
    id: String(row.廠商ID), name: String(row.廠商名稱), email: String(row.Email) || null,
    contactMethod: isContactMethod(method) ? method : null, contactInfo: String(row.主要聯絡資訊),
    contactPerson: String(row.聯絡窗口) || null, otherChannels: String(row.其他聯絡管道) || null,
    stopContact: row.廠商主動要求停止聯絡 === "是", phone: String(row.電話), title: String(row.窗口職稱),
    industry: String(row.產業類別), contactNote: String(row.聯絡備註), notes: String(row.備註),
  };
}

type Built =
  | { status: "ok"; plan: ImportPlan; summary: ImportSummary; rowCount: number; skippedExisting?: number }
  | { status: "blocked"; blockers: GroupBlocker[] }
  | { status: "changed" }
  | { status: "nothing" };

interface BuildContext {
  existing: ExistingSheetData;
  pending: PendingData | null;
  mappings: Record<string, unknown>;
  batch: { batchId: string; createdAt: string; createdBy: string };
}

export function buildCommitPlan(input: UploadInput | StagingInput, context: BuildContext): Built {
  const existing = importVendors(context.existing);
  const { batch } = context;

  if (input.mode === "upload") {
    const targetsOf = new Map(input.sources.map((map) => [map.source, Object.fromEntries(map.keys.map((key, i) => [key, map.targets[i]]))]));
    let candidates = input.rows.map(({ row, ai }) => rewashWithAi(row, targetsOf.get(row.source)!, ai));
    // 補寫剩下的：中斷那批已經新增的廠商（資料來源＝那一批）不再寫；算進「自動去除的列」，驗算才對得上
    let skippedExisting = 0;
    if (input.resumeOf) {
      const label = importSourceLabel(input.resumeOf);
      const written = new Set(context.existing.vendors
        .filter((vendor) => context.existing.vendorDetails[vendor.id]?.dataSource === label)
        .map((vendor) => vendorNameKey(vendor.name)));
      const kept = candidates.filter((c) => !(c.vendorName && written.has(vendorNameKey(c.vendorName))));
      skippedExisting = candidates.length - kept.length;
      candidates = kept;
    }
    const rowCount = candidates.length + input.failed.length;
    if (rowCount === 0) return { status: "nothing" };
    const { plan, summary } = planImport({
      candidates, failed: input.failed, existing, exactDuplicates: input.exactDuplicates + skippedExisting, batch,
    });
    return { status: "ok", plan, summary, rowCount, skippedExisting };
  }

  const pending = context.pending!;
  const records = pending.records.filter((item) =>
    input.include.has(item.kind) && (input.batchIds.size === 0 || input.batchIds.has(item.batchId)));
  for (const id of input.rewashed.keys()) {
    if (!records.some((item) => item.stagingId === id && item.kind === "failed")) return { status: "changed" };
  }
  const candidates: VendorCandidate[] = [];
  for (const item of records) {
    if (candidates.length >= MAX_IMPORT_ROWS) break;
    if (item.kind === "failed") {
      if (!input.rewashed.has(item.stagingId)) continue; // 這次沒重新整理的列維持整理失敗
      const map = mapFor(item, context.mappings);
      if (!map) return { status: "changed" };
      const targets = Object.fromEntries(map.keys.map((key, i) => [key, map.targets[i]]));
      candidates.push(rewashWithAi(
        { id: item.stagingId, rowNumber: item.rowNumber, source: item.source, raw: item.raw, stagingId: item.stagingId },
        targets,
        input.rewashed.get(item.stagingId) ?? null,
      ));
      continue;
    }
    candidates.push(candidateFromStaging(item, item.kind === "duplicate" ? mapFor(item, context.mappings) : null));
  }
  if (candidates.length === 0) return { status: "nothing" };

  const first = planImport({ candidates, failed: [], existing, exactDuplicates: 0, batch });
  const signatures = new Set(first.classification.groups.map((group) => group.signature));
  if (Object.keys(input.decisions).some((signature) => !signatures.has(signature))) return { status: "changed" };
  const second = planDuplicates({
    groups: first.classification.groups,
    decisions: input.decisions,
    candidates,
    existing: [...existing, ...first.plan.vendorsCreate.map(asExisting)],
    batch,
  });
  if (second.blockers.length > 0) return { status: "blocked", blockers: second.blockers };

  const stagingUpdate = new Map(first.plan.stagingUpdate.map((update) => [update.stagingId, update]));
  for (const update of second.plan.stagingUpdate) stagingUpdate.set(update.stagingId, update);
  const plan: ImportPlan = {
    vendorsCreate: [...first.plan.vendorsCreate, ...second.plan.vendorsCreate],
    vendorsUpdate: second.plan.vendorsUpdate,
    stagingAppend: [],
    stagingUpdate: [...stagingUpdate.values()],
  };
  return { status: "ok", plan, summary: combineSummaries(first.summary, second.summary), rowCount: candidates.length };
}

// ---------- 寫入 ----------

/** 0 → A、25 → Z、26 → AA（封存區有 35 欄） */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

type Ranges = { range: string; values: SheetCell[][] }[];

/** 每個要改的欄位一個儲存格；找不到那一列就回傳 null（試算表變了） */
function updateRanges(plan: ImportPlan, vendorRows: Record<string, number>, stagingRows: Record<string, number>) {
  const vendors: Ranges = [];
  for (const update of plan.vendorsUpdate) {
    const row = vendorRows[update.vendorId];
    if (!row) return null;
    for (const [column, value] of Object.entries(update.changes)) {
      const index = VENDOR_COLUMNS.indexOf(column as VendorColumn);
      if (index === -1 || value === undefined) continue;
      vendors.push({ range: `'${SHEET_NAMES.vendors}'!${columnLetter(index)}${row}`, values: [[value]] });
    }
  }
  const staging: Ranges = [];
  for (const update of plan.stagingUpdate) {
    const row = stagingRows[update.stagingId];
    if (!row) return null;
    for (const [column, value] of Object.entries(update.changes)) {
      const index = STAGING_COLUMNS.indexOf(column as (typeof STAGING_COLUMNS)[number]);
      if (index === -1 || value === undefined) continue;
      staging.push({ range: `'${SHEET_NAMES.staging}'!${columnLetter(index)}${row}`, values: [[value]] });
    }
  }
  return { vendors, staging };
}

async function readState(client: ImportWriteClient, input: UploadInput | StagingInput, store: BatchStore) {
  const existing = await readExistingSheets(client);
  if (input.mode === "upload") return { existing, pending: null, mappings: {} };
  const pending = await readPending(client);
  const batchIds = pending.records.filter((item) => item.kind !== "legacy").map((item) => item.batchId);
  const mappings = await store.mappingsOf(batchIds);
  return { existing, pending, mappings };
}

export async function handleImportCommit(request: Request, deps: CommitDeps): Promise<Response> {
  if (!isSameOrigin(request, deps.baseUrl)) return fail(403, "bad_request", "這次的請求無效，請重新整理頁面再試。");

  const user = await deps.getUser(request.headers);
  if (!user) return fail(401, "not_signed_in", "請先登入。");
  if (user.role !== "pr_lead" || !user.clubId) return fail(403, "forbidden", "只有公關長可以匯入舊資料。");
  const clubUser = { ...user, clubId: user.clubId };

  // 資料庫還沒更新（缺 migration）：在讀表、保留批次之前就擋下（12/16 卡住的根本原因）
  if ((await deps.checkSchema()).length > 0) return fail(503, "schema_outdated", SCHEMA_OUTDATED_MESSAGE);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch { /* 不是 JSON */ }
  const parsed = parseCommitRequest(body);
  if ("error" in parsed) return fail(400, "bad_request", parsed.error);
  const { input } = parsed;

  const sheet = await deps.openSheet(clubUser);
  if (sheet.status !== "ok") {
    return sheet.status === "no_spreadsheet"
      ? fail(409, "no_spreadsheet", "還沒有社團資料庫，請先回首頁建立。")
      : fail(503, "not_configured", "匯入功能還沒設定好，請聯絡專案開發者。");
  }
  const { spreadsheetId } = sheet;
  let client = sheet.client;
  const store = deps.createStore(user.id, clubUser.clubId);

  if (input.mode === "upload" && input.resumeOf && !(await store.isResumable(input.resumeOf))) {
    return fail(409, "changed", "要補寫的那一批找不到或還沒核對，這批還沒有寫入。請重新整理頁面，按「核對這一批」。");
  }

  // 2. 用試算表的最新內容重算
  let state;
  try {
    state = await readState(client, input, store);
  } catch (error) {
    if (error instanceof ExistingSheetError) return fail(409, "sheet_unreadable", error.message);
    console.error("import commit: 讀取社團試算表失敗", describeSheetsError(error));
    return fail(502, "sheet_unreadable", "暫時讀不到社團資料庫，這批還沒有寫入，請稍後再試。");
  }
  const batch = { batchId: input.batchId, createdAt: deps.now().toISOString(), createdBy: user.email };
  let built = buildCommitPlan(input, { ...state, batch });
  if (built.status === "changed") {
    return fail(409, "changed", "舊資料封存區或廠商名單剛剛有變動，這批還沒有寫入，請重新整理頁面再試。");
  }
  if (built.status === "nothing") return fail(409, "nothing", "沒有需要處理的列。");
  if (built.status === "blocked") {
    return fail(409, "blocked", "有些疑似重複的組還不能寫入，請依提示修改。這批還沒有寫入。", { blockers: built.blockers });
  }
  // 3. 驗算
  if (!isBalanced(built.summary)) {
    console.error("import commit: 驗算對不上，未寫入");
    return fail(500, "mismatch", "列數驗算對不上，這批沒有寫入。請聯絡專案開發者。");
  }
  let ranges = updateRanges(built.plan, state.existing.vendorRows, state.pending?.rowOf ?? {});
  if (!ranges) return fail(409, "changed", "社團資料庫剛剛有變動，這批還沒有寫入，請重新整理頁面再試。");

  // 4. 登記這一批。保留失敗（例如資料庫連不上、欄位不對）時交易整個取消，什麼都沒保留、也還沒寫表
  let reservation;
  try {
    reservation = await store.reserve({
      batchId: input.batchId,
      spreadsheetId,
      rowCount: built.rowCount,
      kind: input.mode,
      ...(input.mode === "upload" ? { columnMapping: input.sources, sourceName: sourceNameOf(input.sources) } : {}),
    });
  } catch {
    console.error("import commit: 保留批次失敗，未寫入");
    return fail(503, "reserve_failed", "系統暫時記不下這批匯入，這批還沒有寫入社團資料庫。請稍後再試；一直出現請聯絡專案開發者。");
  }
  if (reservation.status === "already_done") return fail(409, "already_done", "這批資料已經寫入過了，不會重複寫入。");
  if (reservation.status === "sheet_changed") {
    return fail(409, "changed", "社團資料庫剛剛被換過，這批還沒有寫入，請重新整理頁面。");
  }
  if (reservation.status === "busy") {
    return reservation.batchStatus === "in_progress"
      ? fail(409, "busy", "有另一批資料正在寫入，這批還沒有寫入。請等它完成後重新整理頁面。")
      : fail(409, "needs_review", "上一批匯入中斷了，還沒核對，這批還沒有寫入。請重新整理頁面，按上方的「核對這一批」。");
  }
  const batchRowId = reservation.id;

  async function stopBeforeWrite(reason: string): Promise<Response> {
    // 沒有安全取消契約：不能釋放保留。即使待核對保存失敗，in_progress 仍阻擋後續匯入。
    try { await store.markNeedsReview(batchRowId, reason); }
    catch { console.error("import commit: 寫入前核對狀態未保存"); }
    return fail(409, "needs_review", "開始寫入前發現資料或權限有變動，這批還沒有寫入社團資料庫。請重新整理頁面，按上方的「核對這一批」確認後就可以重新匯入。");
  }

  // 5. 保留前的讀取可能早於另一批已完成的寫入；不能沿用舊 ID、列號或計畫。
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
    const fresh = await readState(freshSheet.client, input, store);
    const freshBuilt = buildCommitPlan(input, { ...fresh, batch });
    const freshRanges = freshBuilt.status === "ok"
      ? updateRanges(freshBuilt.plan, fresh.existing.vendorRows, fresh.pending?.rowOf ?? {})
      : null;
    if (freshBuilt.status !== "ok" || !freshRanges ||
      JSON.stringify(fresh) !== JSON.stringify(state) ||
      JSON.stringify(freshBuilt.plan) !== JSON.stringify(built.plan) ||
      JSON.stringify(freshRanges) !== JSON.stringify(ranges)) {
      return stopBeforeWrite("prewrite_plan_changed");
    }
    client = freshSheet.client;
    built = freshBuilt;
    ranges = freshRanges;
  } catch {
    return stopBeforeWrite("prewrite_revalidation_failed");
  }

  // 6. 只用保留後重驗的計畫與 client；每一步寫好才記下來
  const { plan } = built;
  const { vendors: vendorRanges, staging: stagingRanges } = ranges;
  const steps: { step: ImportBatchStep; write: () => Promise<unknown> }[] = [
    { step: "vendors_create", write: async () => {
      if (plan.vendorsCreate.length > 0) {
        await client.appendRows(`'${SHEET_NAMES.vendors}'`, plan.vendorsCreate.map((row) => VENDOR_COLUMNS.map((column) => row[column])));
      }
    } },
    { step: "vendors_update", write: async () => {
      if (vendorRanges.length > 0) await client.updateRanges(vendorRanges);
    } },
    { step: "staging", write: async () => {
      if (plan.stagingAppend.length > 0) await client.appendRows(`'${SHEET_NAMES.staging}'`, plan.stagingAppend);
      if (stagingRanges.length > 0) await client.updateRanges(stagingRanges);
    } },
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
    await store.complete(batchRowId, resultCountsOf(built.summary));
  } catch {
    return stop("complete_unrecorded");
  }

  return json({ ok: true, summary: built.summary, ...(built.skippedExisting ? { skippedExisting: built.skippedExisting } : {}) }, 200);
}
