// 「核對這一批」（GOAL-FIX F1，12/16）：POST /api/import/verify。只能在伺服器端 import。
//
// 匯入中斷（寫入中／等核對）時，公關長按「核對這一批」，伺服器重新讀社團試算表，
// 用「資料來源」欄的「Excel 匯入｜<批次編號>」和封存區的「匯入批次」欄找出這一批實際寫進去多少：
//   一列都沒寫進去 → 自動解除（verified_nothing_written），可以重新匯入
//   全部都寫進去了 → 解除並記成完成（verified_all_written）
//   只寫進一部分   → 不改狀態，讓公關長選「補寫剩下的」（verified_partial_resume）或「保留現狀並解除」（verified_partial_kept）
// 讀不到試算表就不改批次狀態。沒有讀表證據不解除；不刪除試算表裡已經寫入的資料。
// 判斷規則（assessBatch、countBatchRows）是純函式，有測試；前端不能自己決定能不能解除。

import type { CurrentUser } from "../current-member.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { describeSheetsError, type SheetCell } from "../sheets/transport.ts";
import { importSourceLabel } from "../washing/write-plan.ts";
import type { ActiveBatchRecord, BatchStore, ResolutionNote } from "./batch-store.ts";
import { SCHEMA_OUTDATED_MESSAGE } from "./schema-check.ts";

/** 從寫入中直接解除要等滿 10 分鐘（資料庫 trigger import_batch_wait 也會擋） */
export const RELEASE_WAIT_MS = 10 * 60 * 1000;

export interface VerifyReadClient {
  readValues(range: string): Promise<SheetCell[][]>;
}

export interface VerifyDeps {
  baseUrl: string;
  getUser(headers: Headers): Promise<CurrentUser | null>;
  openSheet(user: CurrentUser & { clubId: string }): Promise<
    { status: "ok"; client: VerifyReadClient; spreadsheetId: string } | { status: "no_spreadsheet" | "not_configured" }
  >;
  createStore(userId: string, clubId: string): BatchStore;
  /** 缺少的資料庫欄位（lib/import/schema-check.ts） */
  checkSchema(): Promise<string[]>;
  now(): Date;
}

export interface BatchCounts {
  /** 廠商名單裡「資料來源」是這一批的列數（這批新增的廠商） */
  vendors: number;
  /** 舊資料封存區裡「匯入批次」是這一批的列數 */
  staging: number;
}

const BATCH_ID = /^IMP-[0-9]{8}-[0-9]{6}$/;

/** 第 1 列是標題、第 2 列是說明，資料從第 3 列開始；用標題找欄位，不寫死位置 */
function countColumn(table: readonly (readonly SheetCell[])[], header: string, value: string): number {
  const index = (table[0] ?? []).findIndex((cell) => String(cell ?? "").trim() === header);
  if (index === -1) return -1;
  return table.slice(2).filter((row) => String(row[index] ?? "").trim() === value).length;
}

/** 回傳 null＝找不到「資料來源」或「匯入批次」欄（試算表結構不對，不能當成沒寫入） */
export function countBatchRows(
  vendorsTable: readonly (readonly SheetCell[])[],
  stagingTable: readonly (readonly SheetCell[])[],
  batchId: string,
): BatchCounts | null {
  const vendors = countColumn(vendorsTable, "資料來源", importSourceLabel(batchId));
  const staging = countColumn(stagingTable, "匯入批次", batchId);
  if (vendors < 0 || staging < 0) return null;
  return { vendors, staging };
}

export type Assessment = "none" | "all" | "partial";

/**
 * 這批寫進去多少：
 * - 上傳（upload）：每一列都會在封存區留一列（最後一步），所以封存區列數＝列數就是全寫進去了
 * - 補寫（staging）：只改既有的封存區列、不帶這批的編號，只能靠「新增的廠商」和記下的步驟判斷
 * - 步驟記到 staging（最後一步）只差標完成 → 全部寫進去了
 * - 步驟還在 reserved：第一步（新增廠商）沒記下來，之後的步驟還沒開始；這時沒有這批的廠商列 → 沒寫入
 */
export function assessBatch(batch: Pick<ActiveBatchRecord, "kind" | "rowCount" | "step">, counts: BatchCounts): Assessment {
  if (batch.step === "staging") return "all";
  if (batch.kind === "upload") {
    if (counts.vendors === 0 && counts.staging === 0) return "none";
    if (counts.staging >= batch.rowCount) return "all";
    return "partial";
  }
  if (batch.step === "reserved" && counts.vendors === 0) return "none";
  return "partial";
}

export type VerifyAction = "check" | "keep" | "resume";

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  json({ ok: false, code, message, ...extra }, status);

function isSameOrigin(request: Request, baseUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(baseUrl).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

export function parseVerifyInput(body: unknown): { batchId: string; action: VerifyAction } | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { batchId, action } = body as Record<string, unknown>;
  if (typeof batchId !== "string" || !BATCH_ID.test(batchId)) return null;
  if (action !== "check" && action !== "keep" && action !== "resume") return null;
  return { batchId, action };
}

export async function handleImportVerify(request: Request, deps: VerifyDeps): Promise<Response> {
  if (!isSameOrigin(request, deps.baseUrl)) return fail(403, "bad_request", "這次的請求無效，請重新整理頁面再試。");
  const user = await deps.getUser(request.headers);
  if (!user) return fail(401, "not_signed_in", "請先登入。");
  if (user.role !== "pr_lead" || !user.clubId) return fail(403, "forbidden", "只有公關長可以核對匯入批次。");
  const clubUser = { ...user, clubId: user.clubId };

  let input: ReturnType<typeof parseVerifyInput> = null;
  try {
    input = parseVerifyInput(await request.json());
  } catch { /* 不是 JSON */ }
  if (!input) return fail(400, "bad_request", "資料格式不正確，請重新整理頁面再試。");

  if ((await deps.checkSchema()).length > 0) return fail(503, "schema_outdated", SCHEMA_OUTDATED_MESSAGE);

  const store = deps.createStore(user.id, clubUser.clubId);
  const batch = await store.active();
  if (!batch || batch.batchId !== input.batchId) {
    return fail(409, "not_active", "這一批已經處理好了，請重新整理頁面。");
  }

  const sheet = await deps.openSheet(clubUser);
  if (sheet.status !== "ok") {
    return sheet.status === "no_spreadsheet"
      ? fail(409, "no_spreadsheet", "找不到社團資料庫，這批的狀態沒有改變。")
      : fail(503, "not_configured", "匯入功能還沒設定好，請聯絡專案開發者。");
  }
  let counts: BatchCounts | null;
  try {
    const [vendors, staging] = await Promise.all([
      sheet.client.readValues(`'${SHEET_NAMES.vendors}'`),
      sheet.client.readValues(`'${SHEET_NAMES.staging}'`),
    ]);
    counts = countBatchRows(vendors, staging, batch.batchId);
  } catch (error) {
    console.error("import verify: 讀取社團試算表失敗", describeSheetsError(error));
    return fail(502, "sheet_unreadable", "暫時讀不到社團資料庫，這批的狀態沒有改變，請稍後再試。");
  }
  if (!counts) {
    return fail(409, "sheet_unreadable", "社團資料庫的「廠商名單」或「舊資料封存區」標題列和系統不一樣，沒辦法核對。這批的狀態沒有改變，請聯絡專案開發者。");
  }

  const assessment = assessBatch(batch, counts);
  const detail = { assessment, kind: batch.kind, rowCount: batch.rowCount, vendorsWritten: counts.vendors, stagingWritten: counts.staging };

  // 寫入中、還不到 10 分鐘：可能還在寫，只回報數字，不改狀態
  const waitMs = batch.createdAt.getTime() + RELEASE_WAIT_MS - deps.now().getTime();
  if (batch.status === "in_progress" && waitMs > 0) {
    const minutes = Math.max(1, Math.ceil(waitMs / 60000));
    return fail(409, "too_early", `這批可能還在寫入中，請 ${minutes} 分鐘後再核對。這批的狀態沒有改變。`, detail);
  }

  let note: ResolutionNote | null = null;
  if (input.action === "check") {
    if (assessment === "none") note = "verified_nothing_written";
    else if (assessment === "all") note = "verified_all_written";
  } else if (assessment !== "partial") {
    // 畫面上的選項是舊的（例如別人已經處理過）：重新核對一次
    return fail(409, "changed", "這批的寫入狀況跟剛才不一樣，請重新按「核對這一批」。", detail);
  } else if (input.action === "resume") {
    if (batch.kind !== "upload") {
      return fail(409, "bad_request", "從封存區補寫的批次不能補寫，請選「保留現狀並解除」，再從封存區重新處理待處理的列。", detail);
    }
    note = "verified_partial_resume";
  } else {
    note = "verified_partial_kept";
  }

  if (note) {
    try {
      await store.resolve(batch.id, note);
    } catch {
      console.error("import verify: 解除沒有記下來");
      return fail(500, "unrecorded", "核對完成，但狀態沒有記下來。這批的狀態沒有改變，請稍後再試。", detail);
    }
  }
  return json({ ok: true, ...detail, resolved: note }, 200);
}
