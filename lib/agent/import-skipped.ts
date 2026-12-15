// 社團是否已在匯入頁按過「沒有舊資料，略過」（A 線 M5 新增 club.import_skipped_at）。只能在伺服器端 import。
// A 線合併前這個欄位可能還不存在：用 to_jsonb(club) 讀，欄位不存在時回傳 null，不會讓查詢失敗；
// 任何錯誤一律當作「沒有略過」（只影響首頁引導卡的樣式，不擋對話）。
// M13 合併後可改用 lib/import/skip.ts 的 readImportSkipped。

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";

export async function readImportSkippedSafe(db: Kysely<Database>, clubId: string): Promise<boolean> {
  try {
    const row = await sql<{ skipped: boolean | null }>`
      select (to_jsonb(c) ->> 'import_skipped_at') is not null as skipped from club c where c.id = ${clubId}
    `.execute(db);
    return row.rows[0]?.skipped === true;
  } catch {
    return false;
  }
}
