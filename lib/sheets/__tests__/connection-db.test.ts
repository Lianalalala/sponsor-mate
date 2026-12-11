import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createFakeDb } from "../../__tests__/helpers/fake-db.ts";
import { dbMemberDirectory } from "../../members-db.ts";
import { membershipForUser } from "../../members.ts";
import { checkSheetsConnection, type SheetsConnectionDeps } from "../connection-core.ts";
import { readClubSheetBinding } from "../connection-db.ts";
import { SHEET_DEFINITIONS } from "../schema.ts";
import { createSheetsTransport } from "../transport.ts";

const CLUB_A = "11111111-1111-4111-8111-111111111111";

describe("Sheets 綁定 DAL（假 Kysely driver，不連 Neon）", () => {
  it("以參數查單一 club，且只讀 id 與 spreadsheet_id", async () => {
    const fake = createFakeDb(() => [{ id: CLUB_A, spreadsheet_id: "offline-sheet" }]);
    try {
      assert.deepEqual(await readClubSheetBinding(CLUB_A, fake.db), { clubId: CLUB_A, spreadsheetId: "offline-sheet" });
      assert.deepEqual(fake.queries, [{ sql: 'select "id", "spreadsheet_id" from "club" where "id" = $1', parameters: [CLUB_A] }]);
    } finally { await fake.db.destroy(); }
  });

  it("查不到社團與尚未綁定分開處理", async () => {
    let exists = false;
    const fake = createFakeDb(() => exists ? [{ id: CLUB_A, spreadsheet_id: null }] : []);
    try {
      assert.equal(await readClubSheetBinding(CLUB_A, fake.db), null);
      exists = true;
      assert.deepEqual(await readClubSheetBinding(CLUB_A, fake.db), { clubId: CLUB_A, spreadsheetId: null });
    } finally { await fake.db.destroy(); }
  });

  it("不吞掉資料庫錯誤，交由安全入口轉成固定狀態", async () => {
    const fake = createFakeDb(() => { throw new Error("offline-database-error"); });
    try { await assert.rejects(readClubSheetBinding(CLUB_A, fake.db)); }
    finally { await fake.db.destroy(); }
  });

  it("重用正式成員 DAL 與綁定 DAL，社團只來自已驗證 Session 的 Email", async () => {
    const fake = createFakeDb((query) => {
      if (query.sql.includes('from "club_member"')) {
        assert.deepEqual(query.parameters, ["member@example.invalid"]);
        return [{ club_id: CLUB_A, role: "member" }];
      }
      assert.deepEqual(query.parameters, [CLUB_A]);
      return [{ id: CLUB_A, spreadsheet_id: "offline-bound-sheet" }];
    });
    const sessionUser = { email: "Member@example.invalid", emailVerified: true };
    const deps: SheetsConnectionDeps = {
      async getCurrentUser() {
        // 假的已驗證 Session；正式入口以既有 Better Auth getCurrentUser 取得。
        const membership = await membershipForUser(sessionUser, dbMemberDirectory(fake.db));
        return { clubId: membership?.clubId ?? null, role: membership?.role ?? null };
      },
      readBinding: (clubId) => readClubSheetBinding(clubId, fake.db),
      getTokenProvider: () => ({
        async getAccessToken(clubId) { assert.equal(clubId, CLUB_A); return "offline-placeholder"; }, forget() {},
      }),
      createClient: (connection) => createSheetsTransport(connection, async (input) => {
        const url = new URL(String(input));
        assert.ok(url.pathname.startsWith("/v4/spreadsheets/offline-bound-sheet/values/"));
        const range = decodeURIComponent(url.pathname.split("/values/")[1]);
        return Response.json({ range, values: [[...SHEET_DEFINITIONS.find((s) => `'${s.title}'!1:1` === range)!.columns]] });
      }),
    };
    try {
      assert.deepEqual(await checkSheetsConnection(new Headers({ "x-club-id": "other-club", "x-role": "pr_lead" }), deps), { status: "ready" });
      assert.ok(fake.queries.every((query) => query.sql.startsWith("select ")));
      assert.deepEqual(fake.transactions, []);
      sessionUser.emailVerified = false;
      const count = fake.queries.length;
      assert.deepEqual(await checkSheetsConnection(new Headers(), deps), { status: "no_club" });
      assert.equal(fake.queries.length, count, "未驗證 Email 不查成員、綁定或 Google");
    } finally { await fake.db.destroy(); }
  });
});
