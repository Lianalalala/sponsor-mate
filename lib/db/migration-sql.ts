// 把 migration 轉成 SQL 文字：用 Kysely 的 DummyDriver，不連資料庫。
// npm run db:migrate 列出待執行的 SQL，以及離線測試都用這裡。

import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from "kysely";
import type { Migration } from "kysely/migration";

export async function migrationSql(migration: Migration, direction: "up" | "down" = "up"): Promise<string[]> {
  const statements: string[] = [];
  const db = new Kysely<unknown>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (kysely) => new PostgresIntrospector(kysely),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    log: (event) => {
      statements.push(event.query.sql.trim());
    },
  });
  try {
    await migration[direction]?.(db);
  } finally {
    await db.destroy();
  }
  return statements;
}
