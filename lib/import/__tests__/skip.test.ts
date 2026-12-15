// M5：「沒有舊資料，略過」。不連資料庫：handler 用假的 deps，DAL 用 Kysely DummyDriver 看 SQL。
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from "kysely";

import type { CurrentUser } from "../../current-member.ts";
import type { Database } from "../../db/index.ts";
import { handleImportSkip, markImportSkipped, readImportSkipped } from "../skip.ts";

const BASE = "https://sponsor.example.test";
const lead: CurrentUser = { id: "u1", email: "lead@example.com", name: "王小明", clubId: "club-1", role: "pr_lead" };

function request(origin = BASE) {
  return new Request(`${BASE}/api/import/skip`, { method: "POST", headers: { origin } });
}

function deps(user: CurrentUser | null) {
  const marked: string[] = [];
  return { marked, deps: { baseUrl: BASE, getUser: async () => user, mark: async (clubId: string) => { marked.push(clubId); } } };
}

function sqlDb() {
  const statements: { sql: string; parameters: readonly unknown[] }[] = [];
  const db = new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (k) => new PostgresIntrospector(k),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    log: (event) => { statements.push({ sql: event.query.sql, parameters: event.query.parameters }); },
  });
  return { db, statements };
}

describe("略過匯入 API", () => {
  it("公關長按略過：記下自己社團（clubId 來自 session，不採用前端資料）", async () => {
    const { marked, deps: d } = deps(lead);
    const response = await handleImportSkip(request(), d);
    assert.equal(response.status, 200);
    assert.deepEqual(marked, ["club-1"]);
  });

  it("組員、沒登入、跨站請求都不能略過", async () => {
    for (const [user, origin, status] of [
      [{ ...lead, role: "member" as const }, BASE, 403],
      [null, BASE, 401],
      [lead, "https://evil.example", 403],
    ] as const) {
      const { marked, deps: d } = deps(user);
      const response = await handleImportSkip(request(origin), d);
      assert.equal(response.status, status);
      assert.deepEqual(marked, []);
    }
  });
});

describe("略過狀態存在 club.import_skipped_at", () => {
  it("markImportSkipped 只在還沒略過時寫入（保留第一次的時間）", async () => {
    const { db, statements } = sqlDb();
    await markImportSkipped(db, "club-1");
    assert.match(statements[0].sql, /update "club" set "import_skipped_at" = \$1 where "id" = \$2 and "import_skipped_at" is null/);
    assert.equal(statements[0].parameters[1], "club-1");
    await db.destroy();
  });

  it("readImportSkipped 讀同一欄（DummyDriver 沒有資料＝沒有略過）", async () => {
    const { db, statements } = sqlDb();
    assert.equal(await readImportSkipped(db, "club-1"), false);
    assert.match(statements[0].sql, /select "import_skipped_at" from "club" where "id" = \$1/);
    await db.destroy();
  });
});
