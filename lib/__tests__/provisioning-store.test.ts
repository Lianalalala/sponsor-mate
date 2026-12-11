// 建表作業的資料庫存取：不連資料庫的部分。
// 資料庫真正的規則（同時請求、權限、狀態）在 npm run db:check 驗證。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";

import type { Database } from "../db/index.ts";
import { migrationSql } from "../db/migration-sql.ts";
import { migrations } from "../db/migrations.ts";
import {
  dbProvisioningStore,
  releaseProvisioning,
  ProvisioningStoreError,
} from "../provisioning/store.ts";

const CLUB = "00000000-0000-4000-8000-000000000001";
const OP = "00000000-0000-4000-8000-000000000002";

/** 假資料庫：只記錄送出的 SQL，不會真的執行 */
function fakeDb() {
  const queries: string[] = [];
  const db = new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (k) => new PostgresIntrospector(k),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    log: (event) => {
      queries.push(event.query.sql);
    },
  });
  return { db, queries };
}

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => error instanceof ProvisioningStoreError && error.code === code);
}

describe("建表作業：輸入不對時，連資料庫都不碰", () => {
  it("userId 空白 → 建立 store 時就拒絕", () => {
    assert.throws(() => dbProvisioningStore(fakeDb().db, " "), ProvisioningStoreError);
  });

  for (const [name, run] of [
    ["社團 ID 不是 uuid", (s: ReturnType<typeof dbProvisioningStore>) => s.reserve("club-a")],
    ["作業 ID 不是 uuid", (s: ReturnType<typeof dbProvisioningStore>) => s.complete(CLUB, "op-1", "sheet")],
    ["試算表 ID 有不合法字元", (s: ReturnType<typeof dbProvisioningStore>) => s.recordKnownId(CLUB, OP, "a/../b", "save")],
    ["不認識的階段", (s: ReturnType<typeof dbProvisioningStore>) => s.recordKnownId(CLUB, OP, "sheet", "done" as "save")],
    ["不認識的核對原因", (s: ReturnType<typeof dbProvisioningStore>) => s.markNeedsReview(CLUB, OP, "oops" as "creation_unknown")],
  ] as const) {
    it(name, async () => {
      const { db, queries } = fakeDb();
      await rejectsWith(run(dbProvisioningStore(db, "user-1")), "invalid_input");
      assert.deepEqual(queries, []);
    });
  }

  it("解除時沒寫說明 → 拒絕", async () => {
    const { db, queries } = fakeDb();
    await rejectsWith(
      releaseProvisioning(db, { clubId: CLUB, operationId: OP, resolvedBy: "dev", note: " ", evidence: "file_deleted", spreadsheetId: "sheet" }),
      "invalid_input",
    );
    assert.deepEqual(queries, []);
  });

  it("S07：不知道 ID、只說「等過仍查不到」→ 拒絕，不碰資料庫", async () => {
    const { db, queries } = fakeDb();
    const legacy = { clubId: CLUB, operationId: OP, resolvedBy: "dev", note: "等了 10 分鐘 Drive 查不到", evidence: "not_found_after_wait" };
    await rejectsWith(releaseProvisioning(db, legacy as unknown as Parameters<typeof releaseProvisioning>[1]), "invalid_input");
    assert.deepEqual(queries, []);
  });

  it("錯誤訊息是固定文字，不含輸入的內容", async () => {
    const { db } = fakeDb();
    await assert.rejects(dbProvisioningStore(db, "user-1").reserve("secret-looking-value"), (error: Error) => {
      assert.doesNotMatch(error.message, /secret-looking-value/);
      return true;
    });
  });
});

describe("建表作業：每個方法都先鎖社團、再查權限", () => {
  it("reserve 的第一個查詢是鎖住 club 那一列，接著確認是公關長", async () => {
    const { db, queries } = fakeDb();
    // 假資料庫沒有資料，所以會停在「找不到社團」；只看送出的 SQL 順序
    await rejectsWith(dbProvisioningStore(db, "user-1").reserve(CLUB), "club_not_found");
    assert.match(queries[0], /from "club" where "id" = \$1 for update/);
  });
});

describe("建表作業：資料表", () => {
  const migration = migrations["2026-12-04-002-spreadsheet-provisioning"];

  it("同一個社團只能有一筆還沒解除的作業（已完成也算）", async () => {
    const sql = (await migrationSql(migration)).join("\n");
    assert.match(sql, /create unique index spreadsheet_provisioning_one_active on spreadsheet_provisioning \(club_id\) where status <> 'released'/);
  });

  it("沒有存 token 或 Google 回應的欄位", async () => {
    const [create] = await migrationSql(migration);
    assert.doesNotMatch(create, /"\w*(token|response|secret)\w*" /);
  });

  for (const name of ["2026-12-04-002-spreadsheet-provisioning", "2026-12-04-003-spreadsheet-provisioning-fix"]) {
    it(`還原時建立的 function 都刪掉：${name}`, async () => {
      const created = (await migrationSql(migrations[name])).flatMap((s) => s.match(/^create function (\w+)/)?.[1] ?? []);
      const dropped = (await migrationSql(migrations[name], "down")).flatMap((s) => s.match(/^drop function (\w+)/)?.[1] ?? []);
      assert.deepEqual(dropped.sort(), created.sort());
    });
  }

  it("核對紀錄或完成狀態缺欄位時，不會因為 null 被放行（003 修正）", async () => {
    const sql = (await migrationSql(migrations["2026-12-04-003-spreadsheet-provisioning-fix"])).join("\n");
    assert.match(sql, /or coalesce\(resolution is not null .*, false\)\)/);
    assert.match(sql, /coalesce\(stage = 'save', false\)/);
  });
});
