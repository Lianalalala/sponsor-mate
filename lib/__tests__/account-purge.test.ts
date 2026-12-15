// 重設社團、刪除帳號（M11）。
// 1. 服務邏輯：用記憶體裡的假資料庫（照 migration 的外鍵「刪 club 會連帶刪掉哪些表」來模擬），
//    檢查權限、交易、撤銷 token 的順序與結果。資料庫 trigger 本身沒辦法在這裡跑，要在 dev 用 db:check 驗證。
// 2. 送出的 SQL：用 helpers/fake-db 記錄 dbPurgeStore 的查詢，確認只刪 club 那一列（靠外鍵連帶刪除），
//    不對有「不能直接刪」trigger 的寄信、匯入、建表表下 DELETE。
// 3. 清單完整：拿 migration 的 SQL 算出「刪 club 會連帶刪除的表」，必須跟 lib/account/tables.ts 一致。
// 不連資料庫、不呼叫 Google、不花錢。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deleteOwnAccount, dbPurgeStore, resetClub, accountDeletionMode, type PurgeDeps, type PurgeLogCode, type PurgeStore, type PurgeTx } from "../account/purge.ts";
import { revokeClubRefreshToken, trashClubSpreadsheet } from "../account/google.ts";
import { CLUB_CASCADE_TABLES, OPTIONAL_CLUB_TABLES } from "../account/tables.ts";
import { bindingFor, encryptSecret } from "../crypto/secret-box.ts";
import { migrationSql } from "../db/migration-sql.ts";
import { migrations } from "../db/migrations.ts";
import type { MemberRole } from "../members.ts";
import { createFakeDb } from "./helpers/fake-db.ts";

// ───────────────────────── 記憶體裡的假資料庫 ─────────────────────────

type Row = { club_id: string } & Record<string, unknown>;
interface World {
  club: Array<{ id: string; name: string; spreadsheet_id: string | null }>;
  member: Array<{ club_id: string; email: string; role: MemberRole }>;
  /** 其他掛在社團底下的表（每列都有 club_id；刪 club 時連帶刪除） */
  tables: Record<string, Row[]>;
  connection: Array<{ club_id: string; token: string | null }>;
  user: Array<{ id: string; email: string }>;
  session: Array<{ userId: string }>;
  account: Array<{ userId: string }>;
  profile: Array<{ user_id: string }>;
}

function seed(): World {
  const tables: Record<string, Row[]> = {};
  for (const t of [...CLUB_CASCADE_TABLES, ...OPTIONAL_CLUB_TABLES]) {
    if (t === "club_member" || t === "club_connection") continue;
    tables[t] = [{ club_id: "A", id: `${t}-a1` }, { club_id: "A", id: `${t}-a2` }, { club_id: "B", id: `${t}-b1` }];
  }
  return {
    club: [
      { id: "A", name: "示範社團", spreadsheet_id: "sheetA" },
      { id: "B", name: "範例社團", spreadsheet_id: "sheetB" },
    ],
    member: [
      { club_id: "A", email: "lead-a@example.com", role: "pr_lead" },
      { club_id: "A", email: "member-a@example.com", role: "member" },
      { club_id: "B", email: "lead-b@example.com", role: "pr_lead" },
    ],
    tables,
    connection: [{ club_id: "A", token: "enc-A" }, { club_id: "B", token: "enc-B" }],
    user: [
      { id: "u-lead-a", email: "lead-a@example.com" },
      { id: "u-member-a", email: "Member-A@example.com" },
      { id: "u-lead-b", email: "lead-b@example.com" },
    ],
    session: [{ userId: "u-lead-a" }, { userId: "u-member-a" }, { userId: "u-lead-b" }],
    account: [{ userId: "u-lead-a" }, { userId: "u-member-a" }, { userId: "u-lead-b" }],
    profile: [{ user_id: "u-lead-a" }, { user_id: "u-member-a" }, { user_id: "u-lead-b" }],
  };
}

/** 交易：在複本上操作，成功才換回去；拋錯就丟掉（等於 rollback） */
function memoryStore(world: { current: World }, opts: { failOn?: keyof PurgeTx } = {}): PurgeStore & { commits: number } {
  const store = {
    commits: 0,
    async transaction<T>(run: (tx: PurgeTx) => Promise<T>): Promise<T> {
      const w: World = structuredClone(world.current);
      const guard = (name: keyof PurgeTx) => {
        if (opts.failOn === name) throw new Error("模擬資料庫錯誤");
      };
      const tx: PurgeTx = {
        async findMember(email) {
          guard("findMember");
          const m = w.member.find((x) => x.email === email.trim().toLowerCase());
          return m ? { clubId: m.club_id, role: m.role } : null;
        },
        async lockClub(clubId) {
          guard("lockClub");
          const c = w.club.find((x) => x.id === clubId);
          return c ? { name: c.name, spreadsheetId: c.spreadsheet_id } : null;
        },
        async countOtherMembers(clubId, email) {
          return w.member.filter((m) => m.club_id === clubId && m.email !== email.toLowerCase()).length;
        },
        async memberUserIds(clubId) {
          const emails = new Set(w.member.filter((m) => m.club_id === clubId).map((m) => m.email));
          return w.user.filter((u) => emails.has(u.email.toLowerCase())).map((u) => u.id);
        },
        async readEncryptedToken(clubId) {
          return w.connection.find((c) => c.club_id === clubId)?.token ?? null;
        },
        async deleteProfiles(ids) {
          w.profile = w.profile.filter((p) => !ids.includes(p.user_id));
        },
        async deleteClub(clubId) {
          guard("deleteClub");
          // 外鍵 on delete cascade
          w.club = w.club.filter((c) => c.id !== clubId);
          w.member = w.member.filter((m) => m.club_id !== clubId);
          w.connection = w.connection.filter((c) => c.club_id !== clubId);
          for (const t of CLUB_CASCADE_TABLES) if (w.tables[t]) w.tables[t] = w.tables[t].filter((r) => r.club_id !== clubId);
        },
        async sweepOptionalTables(clubId) {
          for (const t of OPTIONAL_CLUB_TABLES) if (w.tables[t]) w.tables[t] = w.tables[t].filter((r) => r.club_id !== clubId);
        },
        async deleteMember(clubId, email) {
          w.member = w.member.filter((m) => !(m.club_id === clubId && m.email === email.toLowerCase()));
        },
        async deleteAuthUser(userId) {
          guard("deleteAuthUser");
          w.session = w.session.filter((s) => s.userId !== userId);
          w.account = w.account.filter((s) => s.userId !== userId);
          w.user = w.user.filter((u) => u.id !== userId);
        },
      };
      const result = await run(tx);
      world.current = w;
      store.commits++;
      return result;
    },
  };
  return store;
}

function setup(opts: { failOn?: keyof PurgeTx; revoke?: () => Promise<boolean> } = {}) {
  const world = { current: seed() };
  const store = memoryStore(world, opts);
  const revoked: Array<{ clubId: string; encryptedToken: string }> = [];
  const trashed: string[] = [];
  const logs: PurgeLogCode[] = [];
  const deps: PurgeDeps = {
    store,
    async revokeClubToken(input) {
      revoked.push(input);
      return opts.revoke ? opts.revoke() : true;
    },
    async trashSpreadsheet(input) {
      trashed.push(input.spreadsheetId);
      return true;
    },
    log: (code) => logs.push(code),
  };
  return { world, store, deps, revoked, trashed, logs };
}

const LEAD_A = { id: "u-lead-a", email: "lead-a@example.com" };
const MEMBER_A = { id: "u-member-a", email: "member-a@example.com" };

function rowsFor(w: World, clubId: string): string[] {
  const left: string[] = [];
  if (w.club.some((c) => c.id === clubId)) left.push("club");
  if (w.member.some((m) => m.club_id === clubId)) left.push("club_member");
  if (w.connection.some((c) => c.club_id === clubId)) left.push("club_connection");
  for (const [t, rows] of Object.entries(w.tables)) if (rows.some((r) => r.club_id === clubId)) left.push(t);
  return left;
}

// ───────────────────────── 重設社團 ─────────────────────────

describe("重設社團", () => {
  it("公關長重設後，該社團在每一張表都查不到資料；其他社團不受影響", async () => {
    const { world, deps, revoked, logs } = setup();
    const result = await resetClub(deps, LEAD_A, { confirmName: "示範社團" });
    assert.deepEqual(result, { ok: true, kind: "club_reset" });
    assert.deepEqual(rowsFor(world.current, "A"), []);
    const before = rowsFor(seed(), "B");
    assert.deepEqual(rowsFor(world.current, "B"), before);
    for (const t of Object.keys(world.current.tables)) {
      assert.equal(world.current.tables[t].filter((r) => r.club_id === "B").length, 1, `${t} 的 B 社團資料不該被刪`);
    }
    // 社團所有成員的個人資料都刪掉；B 社團的保留
    assert.deepEqual(world.current.profile, [{ user_id: "u-lead-b" }]);
    // 個人登入帳號不刪（重設社團不是刪帳號）
    assert.equal(world.current.user.length, 3);
    // 交易成功後才撤銷 token
    assert.deepEqual(revoked, [{ clubId: "A", encryptedToken: "enc-A" }]);
    assert.deepEqual(logs, []);
  });

  it("清單包含其他分支的 vendor_assignment", () => {
    assert.ok((OPTIONAL_CLUB_TABLES as readonly string[]).includes("vendor_assignment"));
  });

  it("組員不能重設社團：什麼都不刪、不撤銷 token", async () => {
    const { world, deps, revoked } = setup();
    const result = await resetClub(deps, MEMBER_A, { confirmName: "示範社團" });
    assert.deepEqual(result, { ok: false, reason: "not_pr_lead" });
    assert.deepEqual(world.current, seed());
    assert.equal(revoked.length, 0);
  });

  it("不在名單上的人不能重設", async () => {
    const { world, deps } = setup();
    const result = await resetClub(deps, { id: "x", email: "nobody@example.com" }, { confirmName: "示範社團" });
    assert.deepEqual(result, { ok: false, reason: "not_member" });
    assert.deepEqual(world.current, seed());
  });

  it("社團名稱輸入不一致就不刪", async () => {
    const { world, deps, revoked } = setup();
    const result = await resetClub(deps, LEAD_A, { confirmName: "範例社團" });
    assert.deepEqual(result, { ok: false, reason: "confirm_mismatch" });
    assert.deepEqual(world.current, seed());
    assert.equal(revoked.length, 0);
  });

  it("資料庫刪除失敗時整筆回復，也不撤銷 token", async () => {
    const { world, deps, revoked } = setup({ failOn: "deleteClub" });
    await assert.rejects(resetClub(deps, LEAD_A, { confirmName: "示範社團" }));
    assert.deepEqual(world.current, seed());
    assert.equal(revoked.length, 0);
  });

  it("撤銷 token 失敗不影響資料刪除，只記錄固定代碼", async () => {
    const { world, deps, logs } = setup({ revoke: async () => { throw new Error("network secret-token-xyz"); } });
    const result = await resetClub(deps, LEAD_A, { confirmName: "示範社團" });
    assert.equal(result.ok, true);
    assert.deepEqual(rowsFor(world.current, "A"), []);
    assert.deepEqual(logs, ["club_token_revoke_failed"]);
  });

  it("試算表預設不動；有勾選才移到垃圾桶", async () => {
    const a = setup();
    await resetClub(a.deps, LEAD_A, { confirmName: "示範社團" });
    assert.deepEqual(a.trashed, []);
    const b = setup();
    await resetClub(b.deps, LEAD_A, { confirmName: "示範社團", trashSpreadsheet: true });
    assert.deepEqual(b.trashed, ["sheetA"]);
  });
});

// ───────────────────────── 刪除我的帳號 ─────────────────────────

describe("刪除我的帳號", () => {
  it("公關長在還有其他成員時不能刪除自己的帳號", async () => {
    const { world, deps, revoked } = setup();
    const result = await deleteOwnAccount(deps, LEAD_A, { confirmEmail: "lead-a@example.com" });
    assert.deepEqual(result, { ok: false, reason: "lead_has_members" });
    assert.deepEqual(world.current, seed());
    assert.equal(revoked.length, 0);
  });

  it("組員：移出社團、刪個人資料與登入帳號；社團其他資料不動", async () => {
    const { world, deps, revoked } = setup();
    const result = await deleteOwnAccount(deps, MEMBER_A, { confirmEmail: "MEMBER-A@example.com" });
    assert.deepEqual(result, { ok: true, kind: "member_account_deleted" });
    const w = world.current;
    assert.equal(w.member.some((m) => m.email === "member-a@example.com"), false);
    assert.equal(w.user.some((u) => u.id === "u-member-a"), false);
    assert.equal(w.session.some((s) => s.userId === "u-member-a"), false);
    assert.equal(w.account.some((s) => s.userId === "u-member-a"), false);
    assert.equal(w.profile.some((p) => p.user_id === "u-member-a"), false);
    assert.ok(w.club.some((c) => c.id === "A"));
    assert.equal(w.tables.mail_draft.filter((r) => r.club_id === "A").length, 2);
    assert.equal(revoked.length, 0);
  });

  it("只剩自己的公關長：等同重設社團＋刪除自己的帳號", async () => {
    const { world, deps, revoked } = setup();
    // 先讓組員自己刪帳號
    await deleteOwnAccount(deps, MEMBER_A, { confirmEmail: MEMBER_A.email });
    const result = await deleteOwnAccount(deps, LEAD_A, { confirmEmail: LEAD_A.email });
    assert.deepEqual(result, { ok: true, kind: "lead_account_deleted" });
    assert.deepEqual(rowsFor(world.current, "A"), []);
    assert.equal(world.current.user.some((u) => u.id === "u-lead-a"), false);
    assert.equal(world.current.session.some((s) => s.userId === "u-lead-a"), false);
    assert.deepEqual(revoked, [{ clubId: "A", encryptedToken: "enc-A" }]);
    assert.deepEqual(rowsFor(world.current, "B"), rowsFor(seed(), "B"));
  });

  it("Email 輸入不一致就不刪", async () => {
    const { world, deps } = setup();
    const result = await deleteOwnAccount(deps, MEMBER_A, { confirmEmail: "someone@example.com" });
    assert.deepEqual(result, { ok: false, reason: "confirm_mismatch" });
    assert.deepEqual(world.current, seed());
  });

  it("刪除登入帳號失敗時，組員仍在名單上（同一個交易）", async () => {
    const { world, deps } = setup({ failOn: "deleteAuthUser" });
    await assert.rejects(deleteOwnAccount(deps, MEMBER_A, { confirmEmail: MEMBER_A.email }));
    assert.deepEqual(world.current, seed());
  });

  it("畫面提示：依角色與其他成員數決定", () => {
    assert.equal(accountDeletionMode("member", 3), "member");
    assert.equal(accountDeletionMode("pr_lead", 1), "lead_blocked");
    assert.equal(accountDeletionMode("pr_lead", 0), "lead_alone");
    assert.equal(accountDeletionMode(null, 0), "no_club");
  });
});

// ───────────────────────── 送出的 SQL ─────────────────────────

describe("dbPurgeStore 送出的 SQL", () => {
  it("只刪 club 那一列、靠外鍵連帶刪除；不直接刪有保護 trigger 的表", async () => {
    const { db, queries, transactions } = createFakeDb((q) => {
      if (q.sql.includes("to_regclass")) return [{ present: true }];
      return [];
    });
    const store = dbPurgeStore(db);
    await store.transaction(async (tx) => {
      await tx.lockClub("A");
      await tx.deleteProfiles(["u1"]);
      await tx.deleteClub("A");
      await tx.sweepOptionalTables("A");
      await tx.deleteAuthUser("u1");
    });
    assert.deepEqual(transactions, ["begin", "commit"]);
    const sqls = queries.map((q) => q.sql);
    assert.ok(sqls.some((s) => /select .* from "club" where "id" = \$1 for update/.test(s)), "要鎖住社團那一列");
    assert.ok(sqls.includes('delete from "club" where "id" = $1'));
    assert.ok(sqls.some((s) => s.startsWith("delete from \"vendor_assignment\" where club_id = $1")));
    for (const guarded of ["mail_draft", "mail_draft_revision", "mail_review_event", "mail_send_attempt", "mail_writeback_job", "mail_send_conflict", "import_batch", "spreadsheet_provisioning"]) {
      assert.equal(sqls.some((s) => new RegExp(`delete from "?${guarded}"?\\b`).test(s)), false, `${guarded} 不能直接刪`);
    }
    assert.ok(sqls.includes('delete from "user" where "id" = $1'));
  });

  it("vendor_assignment 不存在時跳過", async () => {
    const { db, queries } = createFakeDb((q) => (q.sql.includes("to_regclass") ? [{ present: false }] : []));
    await dbPurgeStore(db).transaction((tx) => tx.sweepOptionalTables("A"));
    assert.equal(queries.some((q) => q.sql.startsWith("delete")), false);
  });

  it("交易中出錯會 rollback", async () => {
    const { db, transactions } = createFakeDb((q) => {
      if (q.sql.startsWith('delete from "club"')) throw new Error("x");
      return [];
    });
    await assert.rejects(dbPurgeStore(db).transaction((tx) => tx.deleteClub("A")));
    assert.deepEqual(transactions, ["begin", "rollback"]);
  });
});

// ───────────────────────── 清單完整 ─────────────────────────

describe("會清掉的表跟 migration 一致", () => {
  it("刪 club 會連帶刪除的表＝CLUB_CASCADE_TABLES；有 club_id 的表都在裡面", async () => {
    const statements = (await Promise.all(Object.values(migrations).map((m) => migrationSql(m, "up")))).flat();
    const refs = new Map<string, Array<{ target: string; cascade: boolean }>>();
    const hasClubId = new Set<string>();
    for (const s of statements) {
      const table = s.match(/^create table "(\w+)"/)?.[1];
      if (!table) continue;
      if (/"club_id" uuid/.test(s)) hasClubId.add(table);
      const list = [...s.matchAll(/references "(\w+)" \([^)]*\)( on delete (\w+))?/g)].map((m) => ({ target: m[1], cascade: m[3] === "cascade" }));
      refs.set(table, list);
    }
    // 從 club 開始，沿著 on delete cascade 的外鍵往下找
    const reached = new Set<string>(["club"]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [table, list] of refs) {
        if (reached.has(table)) continue;
        if (list.some((r) => r.cascade && reached.has(r.target))) {
          reached.add(table);
          grew = true;
        }
      }
    }
    reached.delete("club");
    assert.deepEqual([...reached].sort(), [...CLUB_CASCADE_TABLES].sort());
    for (const t of hasClubId) assert.ok(reached.has(t), `${t} 有 club_id，但刪 club 不會連帶刪除`);
    // 掛在社團底下的表，指向其他社團表的外鍵都要是 cascade（不然刪 club 會被擋）
    for (const t of reached) {
      for (const r of refs.get(t) ?? []) {
        if (r.target === "club" || reached.has(r.target)) assert.ok(r.cascade, `${t} → ${r.target} 不是 on delete cascade`);
      }
    }
  });

  it("寄信、匯入、建表的「不能直接刪」trigger 仍在（一般路徑的保護沒有被放寬）", async () => {
    const statements = (await Promise.all(Object.values(migrations).map((m) => migrationSql(m, "up")))).flat().join("\n");
    for (const fn of ["mail_reject_direct_delete", "import_batch_reject_direct_delete", "spreadsheet_provisioning_reject_direct_delete"]) {
      assert.match(statements, new RegExp(`create function ${fn}\\(\\)[\\s\\S]*?if pg_trigger_depth\\(\\) < 2 then[\\s\\S]*?raise exception`));
    }
    for (const t of ["mail_draft", "mail_draft_revision", "mail_review_event", "mail_send_attempt", "mail_writeback_job", "mail_send_conflict"]) {
      assert.match(statements, new RegExp(`create trigger "${t}_no_delete" before delete on "${t}"`));
    }
    assert.doesNotMatch(statements, /sponsor_mate\.purge|current_setting\(/, "不能有繞過保護的設定");
  });
});

// ───────────────────────── Google（假的 fetch） ─────────────────────────

describe("撤銷社團 token、移到垃圾桶（不連 Google）", () => {
  const key = Buffer.alloc(32, 7);
  const encrypted = encryptSecret("refresh-token-A", key, bindingFor("club_refresh_token", "A"));

  it("呼叫 Google revoke endpoint，送出解密後的 refresh token", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: String(init.body) });
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const ok = await revokeClubRefreshToken({ key, clientId: "cid", clientSecret: "secret", fetcher }, { clubId: "A", encryptedToken: encrypted });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://oauth2.googleapis.com/revoke");
    assert.match(calls[0].body, /token=refresh-token-A/);
  });

  it("綁定別的社團的密文解不開：不呼叫 Google、回 false", async () => {
    let called = 0;
    const fetcher = (async () => { called++; return new Response("", { status: 200 }); }) as unknown as typeof fetch;
    const ok = await revokeClubRefreshToken({ key, clientId: "cid", clientSecret: "secret", fetcher }, { clubId: "B", encryptedToken: encrypted });
    assert.equal(ok, false);
    assert.equal(called, 0);
  });

  it("Google 回錯誤或斷線：回 false、不拋錯", async () => {
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    assert.equal(await revokeClubRefreshToken({ key, clientId: "c", clientSecret: "s", fetcher: down }, { clubId: "A", encryptedToken: encrypted }), false);
  });

  it("移到垃圾桶：先換 access token，再 PATCH trashed=true", async () => {
    const calls: Array<{ url: string; method?: string; body: string }> = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), method: init.method, body: String(init.body) });
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const ok = await trashClubSpreadsheet({ key, clientId: "c", clientSecret: "s", fetcher }, { clubId: "A", encryptedToken: encrypted, spreadsheetId: "sheet_A-1" });
    assert.equal(ok, true);
    assert.equal(calls[1].url, "https://www.googleapis.com/drive/v3/files/sheet_A-1?fields=id");
    assert.equal(calls[1].method, "PATCH");
    assert.deepEqual(JSON.parse(calls[1].body), { trashed: true });
  });

  it("試算表 ID 格式不對就不呼叫", async () => {
    let called = 0;
    const fetcher = (async () => { called++; return new Response("{}"); }) as unknown as typeof fetch;
    assert.equal(await trashClubSpreadsheet({ key, clientId: "c", clientSecret: "s", fetcher }, { clubId: "A", encryptedToken: encrypted, spreadsheetId: "../x" }), false);
    assert.equal(called, 0);
  });
});
