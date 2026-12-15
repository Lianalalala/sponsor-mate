// 匯入需要的資料庫欄位有沒有建好（GOAL-FIX F1）。只能在伺服器端 import（讀資料庫）。
//
// 12/16 Liana 驗收時卡住的原因：Neon dev 沒跑 2026-12-16-101-import-batch-meta，import_batch 少了
// source_name、result_counts，保留批次的 INSERT 失敗，前端卻顯示「需要核對」。
// 所以匯入頁一打開、寫入 API 保留批次之前，都先檢查欄位；缺了就顯示設定錯誤，不保留批次。
//
// 檢查「欄位」而不是 migration 名稱：Neon dev 的 migration 紀錄跟程式的名稱不一定一樣（見驗收報告）。

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";

/** 匯入流程會讀寫的欄位（表.欄位）與建立它的 migration */
export const REQUIRED_IMPORT_COLUMNS = [
  { table: "import_batch", column: "kind", migration: "2026-12-13-011-import-batch-kind" },
  { table: "import_batch", column: "column_mapping", migration: "2026-12-13-011-import-batch-kind" },
  { table: "import_batch", column: "source_name", migration: "2026-12-16-101-import-batch-meta" },
  { table: "import_batch", column: "result_counts", migration: "2026-12-16-101-import-batch-meta" },
  { table: "club", column: "import_skipped_at", migration: "2026-12-16-102-club-import-skipped" },
] as const;

export const SCHEMA_OUTDATED_MESSAGE =
  "系統資料庫需要更新，匯入暫時不能使用。請專案開發者執行 npm run db:migrate -- --apply 後再重新整理這一頁。";

/** 回傳缺少的「表.欄位」；present 是資料庫裡有的「表.欄位」 */
export function missingImportColumns(present: Iterable<string>): string[] {
  const have = new Set(present);
  return REQUIRED_IMPORT_COLUMNS.map(({ table, column }) => `${table}.${column}`).filter((key) => !have.has(key));
}

/** 讀 information_schema；只有 SELECT */
export async function checkImportSchema(db: Kysely<Database>): Promise<string[]> {
  const tables = [...new Set(REQUIRED_IMPORT_COLUMNS.map((item) => item.table))];
  const result = await sql<{ table_name: string; column_name: string }>`
    select table_name, column_name from information_schema.columns
    where table_schema = current_schema() and table_name in (${sql.join(tables)})`.execute(db);
  return missingImportColumns(result.rows.map((row) => `${row.table_name}.${row.column_name}`));
}
