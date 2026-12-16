// 只讀的診斷程式（12/16，GOAL-FIX F1）：查 migration 有沒有跑、匯入批次最近幾筆的狀態。
// 保護：
// - 只在 .env.local 的 DEV_DB_ENDPOINT 指定的開發用 Neon branch 執行（見 lib/db/dev-endpoint.ts）
// - 整段包在 BEGIN READ ONLY … ROLLBACK 裡，只有 SELECT
// - 不印連線字串、email、token、試算表 ID 或試算表內容
//
// 用法（Mac Terminal）：node --env-file=.env.local scripts/diag-import.ts

import pg from "pg";

import { checkDevEndpoint, DEV_ENDPOINT_MESSAGES } from "../lib/db/dev-endpoint.ts";

const url = process.env.DATABASE_URL ?? "";
const guard = checkDevEndpoint(url, process.env.DEV_DB_ENDPOINT);
if (!guard.ok) {
  console.error(DEV_ENDPOINT_MESSAGES[guard.reason]);
  process.exit(1);
}
console.log(`連線的開發 branch endpoint：${guard.endpoint}`);

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("BEGIN READ ONLY");

  const migrationTable = await client.query(
    "select table_name from information_schema.tables where table_name in ('kysely_migration') and table_schema = 'public'",
  );
  if (migrationTable.rowCount === 0) {
    console.log("migration 紀錄表：不存在");
  } else {
    const done = await client.query("select name, timestamp from kysely_migration order by timestamp, name");
    const names = done.rows.map((row) => row.name as string);
    console.log(`migration 已執行 ${names.length} 個（依執行時間）：`);
    for (const row of done.rows) console.log(`  ${new Date(row.timestamp).toISOString()}  ${row.name}`);
    // 資料庫跑過、但這個分支的 lib/db/migrations.ts 沒有的 migration：npm run db:migrate 會因此拒絕執行
    const { migrations } = await import("../lib/db/migrations.ts");
    const unknown = names.filter((name) => !(name in migrations));
    console.log("資料庫有、程式沒有的 migration：", unknown.length ? unknown : "（無）");
    console.log("程式有、資料庫還沒跑的 migration：", Object.keys(migrations).filter((name) => !names.includes(name)));
    for (const needed of ["2026-12-13-011-import-batch-kind", "2026-12-16-101-import-batch-meta"]) {
      console.log(`  ${needed}：${names.includes(needed) ? "已執行" : "沒有執行"}`);
    }
  }

  const columns = await client.query(
    "select column_name from information_schema.columns where table_name = 'import_batch' and table_schema = 'public' order by ordinal_position",
  );
  const columnNames = columns.rows.map((row) => row.column_name as string);
  console.log("import_batch 欄位：", columnNames);

  const tables = await client.query("select table_name from information_schema.tables where table_schema = 'public' order by 1");
  console.log("資料表：", tables.rows.map((row) => row.table_name));
  const triggers = await client.query("select tgname from pg_trigger where tgrelid = 'import_batch'::regclass and not tgisinternal order by 1");
  console.log("import_batch trigger：", triggers.rows.map((row) => row.tgname));
  const constraints = await client.query("select conname from pg_constraint where conrelid = 'import_batch'::regclass order by 1");
  console.log("import_batch constraint：", constraints.rows.map((row) => row.conname));
  const clubColumns = await client.query(
    "select column_name from information_schema.columns where table_name = 'club' and table_schema = 'public' order by ordinal_position",
  );
  console.log("club 欄位：", clubColumns.rows.map((row) => row.column_name));

  const optional = ["kind", "source_name"].filter((name) => columnNames.includes(name));
  const select = ["batch_id", "status", "step", "review_reason", "row_count", "created_at", "updated_at", "resolution_note", ...optional]
    .filter((name) => columnNames.includes(name));
  if (select.length > 0) {
    const recent = await client.query(
      `select ${select.map((name) => `"${name}"`).join(", ")}, (column_mapping is not null) as has_mapping
         from import_batch order by created_at desc limit 10`.replace(
        ", (column_mapping is not null) as has_mapping",
        columnNames.includes("column_mapping") ? ", (column_mapping is not null) as has_mapping" : "",
      ),
    );
    console.log(`import_batch 最近 ${recent.rowCount} 筆（新到舊）：`);
    for (const row of recent.rows) {
      // source_name 只有檔名；為了不印資料內容，只印長度
      const { source_name: sourceName, ...rest } = row as Record<string, unknown>;
      console.log({ ...rest, ...(optional.includes("source_name") ? { source_name_len: typeof sourceName === "string" ? sourceName.length : null } : {}) });
    }
  }
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
