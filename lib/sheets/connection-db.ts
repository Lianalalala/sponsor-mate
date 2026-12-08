// 伺服器內部 DAL；正式程式由 connection.ts 的 server-only 入口使用。
import type { Kysely } from "kysely";
import { getDb, type Database } from "../db/index.ts";
import type { ClubSheetBinding } from "./connection-core.ts";

/** clubId 只能來自已驗證 Session 對應的 Neon 成員資料，不能來自 HTTP 輸入。 */
export async function readClubSheetBinding(clubId: string, db?: Kysely<Database>): Promise<ClubSheetBinding | null> {
  const row = await (db ?? getDb())
    .selectFrom("club")
    .select(["id", "spreadsheet_id"])
    .where("id", "=", clubId)
    .executeTakeFirst();
  return row ? { clubId: row.id, spreadsheetId: row.spreadsheet_id } : null;
}
