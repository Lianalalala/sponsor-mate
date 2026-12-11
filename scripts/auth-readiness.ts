// 預設只看本程序設定存在性，不顯示值、不連資料庫。
// --check-database --expected-endpoint ep-... 才做 readonly metadata 查詢；不 migration／seed。
import { sql } from "kysely";
import { inspectAuthEnvironment, inspectAuthTables } from "../lib/auth-readiness.ts";
import { createDb } from "../lib/db/index.ts";

const args = process.argv.slice(2);
const report = inspectAuthEnvironment(process.env, "https://sponsor-mate.vercel.app");
console.log(JSON.stringify({ environment: report }));
if (args.includes("--check-database")) {
  const expected = args[args.indexOf("--expected-endpoint") + 1];
  let targetMatches = false;
  try {
    targetMatches = args.includes("--expected-endpoint") && /^ep-[a-z0-9-]+$/.test(expected) &&
      new URL(process.env.DATABASE_URL ?? "").hostname.split(".")[0].replace(/-pooler$/, "") === expected;
  } catch { /* 不輸出 URL／例外 */ }
  if (!targetMatches || !report.checks.databaseUrlValid) {
    console.log(JSON.stringify({ database: { status: "target_not_confirmed", queried: false } }));
    process.exitCode = 1;
  } else {
    const db = createDb(process.env.DATABASE_URL!);
    try {
      const result = await db.transaction().setAccessMode("read only").execute(trx => sql<{ table_name: string }>`
        select table_name from information_schema.tables
        where table_schema = current_schema() and table_type = 'BASE TABLE'
          and table_name in ('user', 'session', 'account', 'verification')
      `.execute(trx));
      const checked = inspectAuthTables(result.rows.map(r => r.table_name));
      console.log(JSON.stringify({ database: { ...checked, queried: true, note: "table_presence_only_not_full_schema_or_e2e" } }));
      if (checked.status !== "tables_present") process.exitCode = 1;
    } catch {
      console.log(JSON.stringify({ database: { status: "unavailable", queried: true } })); process.exitCode = 1;
    } finally { await db.destroy(); }
  }
} else {
  console.log(JSON.stringify({ database: { status: "not_checked", queried: false } }));
}
