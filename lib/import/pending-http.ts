// GET /api/import/pending：舊資料封存區的待處理狀況（D-041）。只能在伺服器端 import；只開放公關長（washingEndpoint）。
//
// 回傳：
//   counts      /import 上方的提示：疑似重複幾組幾列、整理失敗幾列、舊版匯入留下幾列
//   groups      疑似重複頁要顯示的組（用封存區的列和廠商名單的最新內容重新分組）
//   failed      整理失敗的列（原文＋當初的欄位對應），瀏覽器拿去重新清洗
// 不寫入任何資料。回應不含 token、試算表 ID。

import type { ImportAccess } from "../current-member.ts";
import { describeSheetsError } from "../sheets/transport.ts";
import { ExistingSheetError, readExistingSheets } from "../sheets/existing-read.ts";
import type { BatchStore } from "./batch-store.ts";
import { classifyRows } from "./classify.ts";
import type { ImportWriteClient } from "./commit.ts";
import { importVendors } from "./commit.ts";
import { countPending, mapFor, readPending } from "./pending.ts";
import { candidateFromStaging } from "./staging-row.ts";

type Access = Extract<ImportAccess, { allowed: true }>;

export interface PendingDeps {
  openSheet(user: Access["user"] & { clubId: string }): Promise<
    { status: "ok"; client: ImportWriteClient; spreadsheetId: string } | { status: "no_spreadsheet" | "not_configured" }
  >;
  createStore(userId: string, clubId: string): BatchStore;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const BATCH_ID = /^IMP-[0-9]{8}-[0-9]{6}$/;

/** batchIds：只看這幾批留下的列（剛上傳完的疑似重複頁、結果頁驗算用）；空的＝全部 */
export async function handlePending(access: Access, deps: PendingDeps, batchIds: string[] = []): Promise<Response> {
  if (batchIds.length > 20 || batchIds.some((id) => !BATCH_ID.test(id))) return json({ error: "批次編號格式不正確" }, 400);
  const only = new Set(batchIds);
  const { user } = access;
  if (user.role !== "pr_lead" || !user.clubId) return json({ error: "只有公關長可以匯入舊資料" }, 403);
  const sheet = await deps.openSheet({ ...user, clubId: user.clubId });
  if (sheet.status !== "ok") return json({ error: "還沒有社團資料庫，或匯入功能還沒設定好。" }, 409);

  try {
    const [existing, all] = await Promise.all([readExistingSheets(sheet.client), readPending(sheet.client)]);
    const pending = only.size === 0 ? all : { ...all, records: all.records.filter((record) => only.has(record.batchId)) };
    const store = deps.createStore(user.id, user.clubId);
    const mappings = await store.mappingsOf(pending.records.filter((r) => r.kind !== "legacy").map((r) => r.batchId));
    const counts = countPending(pending.records);

    const duplicates = pending.records
      .filter((record) => record.kind === "duplicate")
      .map((record) => candidateFromStaging(record, mapFor(record, mappings)));
    const classification = classifyRows(duplicates, importVendors(existing));
    const byId = new Map(duplicates.map((row) => [row.id, row]));
    const groups = classification.groups.map((group) => ({ ...group, rows: group.rowIds.map((id) => byId.get(id)!) }));

    const failed = pending.records
      .filter((record) => record.kind === "failed")
      .map((record) => ({
        stagingId: record.stagingId,
        rowNumber: record.rowNumber,
        source: record.source,
        raw: record.raw,
        map: mapFor(record, mappings),
      }));

    return json({
      counts: {
        duplicateRows: counts.duplicate,
        duplicateGroups: groups.length,
        failedRows: counts.failed,
        legacyRows: counts.legacy,
        unreadable: pending.unreadable + pending.duplicateIds,
      },
      groups,
      failed,
    });
  } catch (error) {
    if (error instanceof ExistingSheetError) return json({ error: error.message }, 409);
    console.error("import pending: 讀取失敗", describeSheetsError(error));
    return json({ error: "暫時讀不到舊資料封存區，請稍後重新整理。" }, 502);
  }
}
