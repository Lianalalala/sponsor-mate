// 匯入廠商與聯絡方式的兩支 API。只能在伺服器端 import。
//   POST /api/import/vendors/read    讀檔，回傳每個分頁的欄位名稱、前幾列、猜好的對應（不寫入）
//   POST /api/import/vendors/commit  dryRun=1 只算統計給公關長確認；否則登記批次後整批寫入①
// 權限：washingEndpoint 先驗證 session 與公關長角色；commit 另外檢查請求來源。
// 回應只含統計與固定訊息，錯誤紀錄只記代碼。

import { readClubConnectConfig } from "../club-connect/deps.ts";
import { getDb } from "../db/index.ts";
import { dbBatchStore } from "../import/batch-store.ts";
import { openClubSheet } from "../import/club-sheet.ts";
import { ExistingSheetError, readExistingSheets } from "../sheets/existing-read.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsError } from "../sheets/transport.ts";
import { pickSheet, readUpload, UserFacingError } from "../washing/http.ts";
import { VENDOR_COLUMNS } from "../washing/write-plan.ts";
import { checkImportAccess, type ImportAccess } from "../current-member.ts";
import { guessMapping, IMPORT_FIELDS, planVendorImport, validateMapping } from "./plan.ts";

type Access = Extract<ImportAccess, { allowed: true }>;
const PREVIEW_ROWS = 5;
const MAX_VENDORS = 500; // 跟 import_batch 的列數上限一致

export async function readVendorFile(request: Request): Promise<Response> {
  const upload = await readUpload(request);
  return Response.json({
    fileName: upload.fileName,
    fields: IMPORT_FIELDS,
    sheets: upload.sheets.map(({ sheetName, table }) => ({
      sheetName,
      headers: table.headers,
      rowCount: table.rows.length,
      preview: table.rows.slice(0, PREVIEW_ROWS),
      guess: guessMapping(table.headers, table.rows.slice(0, 30)),
    })),
  });
}

function isSameOrigin(request: Request, baseUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(baseUrl).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

function taipeiBatchId(now: Date): string {
  const t = new Date(now.getTime() + 8 * 3600 * 1000).toISOString(); // YYYY-MM-DDTHH:MM:SS
  return `IMP-${t.slice(0, 10).replaceAll("-", "")}-${t.slice(11, 19).replaceAll(":", "")}`;
}

export async function commitVendorFile(request: Request, access: Access): Promise<Response> {
  const config = readClubConnectConfig();
  if (!config) throw new UserFacingError("匯入功能還沒設定好，請聯絡專案開發者。", 503);
  if (!isSameOrigin(request, config.baseUrl)) throw new UserFacingError("這次的請求無效，請重新整理頁面再試。", 403);
  const { user } = access;
  if (user.role !== "pr_lead" || !user.clubId) throw new UserFacingError("只有公關長可以匯入", 403);

  const upload = await readUpload(request);
  const { sheet } = pickSheet(upload);
  let mappingInput: unknown = null;
  try {
    mappingInput = JSON.parse(String(upload.form.get("mapping") ?? ""));
  } catch { /* 下面一起擋 */ }
  const mapping = validateMapping(mappingInput, sheet.table.headers.length);
  if (!mapping) throw new UserFacingError("欄位對應不完整：請選好「廠商名稱」是哪一欄，而且同一欄不能對到兩個欄位。");
  const dryRun = upload.form.get("dryRun") === "1";

  const opened = await openClubSheet({ ...user, clubId: user.clubId });
  if (opened.status !== "ok") {
    throw new UserFacingError(opened.status === "no_spreadsheet" ? "還沒有社團資料庫，請先建立。" : "匯入功能還沒設定好，請聯絡專案開發者。", 409);
  }
  const { spreadsheetId } = opened;
  let client = opened.client;

  let existing;
  try {
    existing = await readExistingSheets(client);
  } catch (error) {
    if (error instanceof ExistingSheetError) throw new UserFacingError(error.message, 409);
    if (error instanceof SheetsError && error.code === "authorization") {
      throw new UserFacingError("社團 Google 帳號的授權無法使用，請聯絡專案開發者。", 502);
    }
    console.error("vendor import: 讀取①失敗", error instanceof SheetsError ? error.code : "unknown");
    throw new UserFacingError("暫時讀不到社團資料庫，還沒有寫入，請稍後再試。", 502);
  }

  const now = new Date();
  const batchId = taipeiBatchId(now);
  const context = {
    batchId,
    createdAt: now.toISOString(),
    createdBy: user.email,
  };
  let result = planVendorImport(sheet.table, mapping, existing.vendors, context);
  const sample = result.create.slice(0, PREVIEW_ROWS).map((row) => ({
    name: row.廠商名稱,
    method: row.主要聯絡方式,
    email: row.Email,
    phone: row.電話,
    other: row.其他聯絡管道,
    contact: row.聯絡窗口,
  }));
  if (dryRun) return Response.json({ ok: true, dryRun: true, stats: result.stats, sample });

  if (result.create.length === 0) throw new UserFacingError("沒有要新增的廠商（可能都已經在資料庫裡了）。");
  if (result.create.length > MAX_VENDORS) throw new UserFacingError(`一次最多匯入 ${MAX_VENDORS} 家廠商，請分成幾個檔案。`);

  // 登記這一批：同一社團同時只能寫一批；寫到一半出錯就標等核對，不自動重寫
  const store = dbBatchStore(getDb(), user.id, user.clubId);
  const reservation = await store.reserve({ batchId, spreadsheetId, rowCount: result.create.length });
  if (reservation.status === "already_done") throw new UserFacingError("這批資料已經寫入過了。", 409);
  if (reservation.status === "sheet_changed") throw new UserFacingError("社團資料庫剛剛被換過，還沒有寫入，請重新整理。", 409);
  if (reservation.status === "busy") {
    throw new UserFacingError(
      reservation.batchStatus === "in_progress" ? "有另一批資料正在寫入，請稍後再試。" : "上一批匯入還在等開發者核對，核對完成前不能再匯入。",
      409,
    );
  }
  const id = reservation.id;
  async function stopBeforeWrite(reason: string): Promise<Response> {
    // 現有 Store 沒有安全取消接口；不得自行解除保留或讓舊請求重送。
    await store.markNeedsReview(id, reason).catch(() => {});
    return Response.json({ ok: false, code: "needs_review", message: "批次保留後的資料或權限無法確認，這批尚未寫入。請勿重送，請聯絡專案開發者核對保留批次。" },
      { status: 409, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const current = await checkImportAccess(request.headers);
    if (!current.allowed || current.user.id !== user.id || current.user.email !== user.email ||
      current.user.role !== "pr_lead" || current.user.clubId !== user.clubId) {
      return stopBeforeWrite("prewrite_access_changed");
    }
    const freshSheet = await openClubSheet({ ...current.user, clubId: user.clubId });
    if (freshSheet.status !== "ok" || freshSheet.spreadsheetId !== spreadsheetId) {
      return stopBeforeWrite("prewrite_binding_changed");
    }
    const fresh = await readExistingSheets(freshSheet.client);
    const freshPlan = planVendorImport(sheet.table, mapping, fresh.vendors, context);
    if (JSON.stringify(fresh) !== JSON.stringify(existing) || JSON.stringify(freshPlan) !== JSON.stringify(result)) {
      return stopBeforeWrite("prewrite_plan_changed");
    }
    result = freshPlan;
    client = freshSheet.client;
  } catch {
    return stopBeforeWrite("prewrite_revalidation_failed");
  }
  // 僅使用重驗後的計畫；此檢查無法原子阻擋之後的外部人工編輯。
  try {
    await client.appendRows(`'${SHEET_NAMES.vendors}'`, result.create.map((row) => VENDOR_COLUMNS.map((c) => row[c])));
  } catch (error) {
    const unknown = error instanceof SheetsError && error.writeOutcome === "unknown";
    await store.markNeedsReview(id, unknown ? "write_failed_vendors_create_unknown" : "write_failed_vendors_create").catch(() => {});
    throw new UserFacingError("寫入社團資料庫時中斷，可能只寫進一部分。請不要重按、不要手動修改試算表，並聯絡專案開發者核對。", 502);
  }
  try {
    // 這個流程沒有②③⑤要寫；步驟直接推到最後才能標完成（import_batch 的規則）
    await store.advance(id, "vendors_create");
    await store.advance(id, "staging");
    await store.complete(id);
  } catch {
    await store.markNeedsReview(id, "progress_unrecorded_vendors_create").catch(() => {});
    console.error("vendor import: 已寫入但紀錄沒更新");
    return Response.json({ ok: false, code: "write_unconfirmed", message: "資料可能已寫入，但完成狀態尚未保存。請勿重送，請聯絡開發者核對。" },
      { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ ok: true, dryRun: false, stats: result.stats });
}
