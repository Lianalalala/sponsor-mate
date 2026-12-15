// 首頁引導卡用：社團是否已在匯入頁按過「沒有舊資料，略過」。只能在伺服器端 import。
// M13：改用 A 線的 lib/import/skip.ts（club.import_skipped_at）；任何錯誤一律當作「沒有略過」
// （只影響首頁引導卡的樣式，不擋對話）。

import type { Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import { readImportSkipped } from "../import/skip.ts";

export async function readImportSkippedSafe(db: Kysely<Database>, clubId: string): Promise<boolean> {
  try {
    return await readImportSkipped(db, clubId);
  } catch {
    return false;
  }
}
