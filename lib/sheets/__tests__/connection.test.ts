import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ClubTokenError } from "../../club-connect/access-token.ts";
import type { CurrentUser } from "../../current-member.ts";
import {
  checkSheetsConnection,
  handleSheetsConnectionStatus,
  resolveSheetsConnection,
  SheetsConnectionError,
  type ClubSheetBinding,
  type SheetsConnectionDeps,
} from "../connection-core.ts";
import { SHEET_DEFINITIONS } from "../schema.ts";
import { createSheetsTransport } from "../transport.ts";

const CLUB_A = "11111111-1111-4111-8111-111111111111";
const CLUB_B = "22222222-2222-4222-8222-222222222222";
const SHEET_A = "offline-sheet-a";
const SHEET_B = "offline-sheet-b";
const OFFLINE_ONLY = "offline-placeholder-not-a-credential";
const PRIVATE_ERROR = "offline-private-error@example.invalid SQL and private data";
const headers = () => new Headers({ cookie: "offline-session-a" });
type Actor = Pick<CurrentUser, "clubId" | "role">;

/** 只有假的 Session 結果與 HTTP；不載入環境檔、不呼叫正式依賴。 */
function fixture() {
  const state = {
    actor: { clubId: CLUB_A, role: "member" } as Actor | null,
    binding: { clubId: CLUB_A, spreadsheetId: SHEET_A } as ClubSheetBinding | null,
  };
  const calls = { users: 0, bindings: [] as string[], providers: 0, tokens: [] as string[], forgotten: [] as string[], urls: [] as URL[] };
  const deps: SheetsConnectionDeps = {
    async getCurrentUser() { calls.users++; return state.actor; },
    async readBinding(clubId) { calls.bindings.push(clubId); return state.binding; },
    getTokenProvider() {
      calls.providers++;
      return {
        async getAccessToken(clubId) { calls.tokens.push(clubId); return OFFLINE_ONLY; },
        forget(clubId) { calls.forgotten.push(clubId); },
      };
    },
    createClient(connection) {
      return createSheetsTransport(connection, async (input, init) => {
        const url = new URL(String(input));
        calls.urls.push(url);
        assert.equal(init?.method, "GET");
        assert.equal(init?.body, undefined);
        assert.equal(init?.cache, "no-store");
        assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${OFFLINE_ONLY}`);
        const range = decodeURIComponent(url.pathname.split("/values/")[1]);
        const sheet = SHEET_DEFINITIONS.find((s) => range === `'${s.title}'!1:1`);
        assert.ok(sheet, "只能讀取既有分頁的標題列");
        return Response.json({ range, values: [[...sheet.columns]] });
      });
    },
  };
  return { deps, state, calls };
}

const request = (suffix = "", requestHeaders = headers()) =>
  new Request(`https://example.invalid/api/club/sheets/status${suffix}`, { headers: requestHeaders });

async function expectResponse(deps: SheetsConnectionDeps, status: string, httpStatus: number) {
  const response = await handleSheetsConnectionStatus(request(), deps);
  assert.equal(response.status, httpStatus);
  assert.deepEqual(await response.json(), { status });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("vary"), "Cookie");
}

describe("可信社團 SheetsConnection（完全離線）", () => {
  for (const role of ["member", "pr_lead"] as const) {
    it(`${role} 可讀取五頁標題，HTTP 不回傳 ID、欄位、資料或憑證`, async () => {
      const f = fixture();
      f.state.actor!.role = role;
      await expectResponse(f.deps, "ready", 200);
      assert.equal(f.calls.urls.length, 5);
      assert.deepEqual(f.calls.tokens, Array(5).fill(CLUB_A));
      assert.ok(f.calls.bindings.every((id) => id === CLUB_A));
      assert.ok(f.calls.urls.every((url) => url.pathname.startsWith(`/v4/spreadsheets/${SHEET_A}/values/`)));
    });
  }

  it("未登入：不查綁定、不取 token、不呼叫 Google", async () => {
    const f = fixture(); f.state.actor = null;
    await expectResponse(f.deps, "not_signed_in", 401);
    assert.deepEqual(f.calls.bindings, []);
    assert.equal(f.calls.providers, 0);
    assert.deepEqual(f.calls.urls, []);
  });

  it("沒有社團：不取 token、不讀 Google", async () => {
    const f = fixture(); f.state.actor = { clubId: null, role: null };
    await expectResponse(f.deps, "no_club", 403);
    assert.deepEqual(f.calls.bindings, []);
    assert.equal(f.calls.providers, 0);
  });

  for (const role of [null, "owner"] as const) {
    it(`沒有有效角色 ${String(role)} 時拒絕`, async () => {
      const f = fixture(); f.state.actor = { clubId: CLUB_A, role } as Actor;
      await expectResponse(f.deps, "forbidden", 403);
      assert.deepEqual(f.calls.bindings, []);
      assert.equal(f.calls.providers, 0);
    });
  }

  it("未綁定回傳 needs_setup，不取得 token、不建立或讀取試算表", async () => {
    const f = fixture(); f.state.binding!.spreadsheetId = null;
    await expectResponse(f.deps, "needs_setup", 200);
    assert.equal(f.calls.providers, 0);
    assert.deepEqual(f.calls.tokens, []);
    assert.deepEqual(f.calls.urls, []);
  });

  it("找不到社團綁定不視為尚未設定", async () => {
    const f = fixture(); f.state.binding = null;
    await expectResponse(f.deps, "forbidden", 403);
    assert.equal(f.calls.providers, 0);
  });

  it("DAL 回傳其他社團的綁定也不能使用", async () => {
    const f = fixture(); f.state.binding = { clubId: CLUB_B, spreadsheetId: SHEET_B };
    await expectResponse(f.deps, "forbidden", 403);
    assert.equal(f.calls.providers, 0);
    assert.deepEqual(f.calls.urls, []);
  });

  it("損壞的 spreadsheetId 不送往 Google", async () => {
    const f = fixture(); f.state.binding!.spreadsheetId = "../another-sheet?private=1";
    await expectResponse(f.deps, "unavailable", 503);
    assert.equal(f.calls.providers, 0);
  });

  it("綁定資料庫查詢錯誤安全回傳，不洩漏 SQL 或資料", async () => {
    const f = fixture(); f.deps.readBinding = async () => { throw new Error(PRIVATE_ERROR); };
    await expectResponse(f.deps, "database_error", 503);
    assert.equal(f.calls.providers, 0);
  });

  it("Session／成員查詢失敗不降級放行", async () => {
    const f = fixture(); f.deps.getCurrentUser = async () => { throw new Error(PRIVATE_ERROR); };
    await expectResponse(f.deps, "unavailable", 503);
    assert.deepEqual(f.calls.bindings, []);
  });

  it("token provider 未設定時不呼叫 Google", async () => {
    const f = fixture(); f.deps.getTokenProvider = () => null;
    await expectResponse(f.deps, "not_configured", 503);
    assert.deepEqual(f.calls.urls, []);
  });

  for (const code of ["revoked", "not_connected", "missing_scopes", "decrypt_failed", "invalid_state", "temporary_failure"] as const) {
    it(`token provider ${code}：不讀 Google、不重試且只回傳固定狀態`, async () => {
      const f = fixture(); let attempts = 0;
      f.deps.getTokenProvider = () => ({
        async getAccessToken() { attempts++; throw new ClubTokenError(code); },
        forget() { assert.fail("不擅自更動授權或重試"); },
      });
      const requiresAuthorization = ["revoked", "not_connected", "missing_scopes"].includes(code);
      await expectResponse(f.deps, requiresAuthorization ? "authorization_required" : "unavailable", requiresAuthorization ? 409 : 503);
      assert.equal(attempts, 1);
      assert.deepEqual(f.calls.urls, []);
    });
  }

  it("token 層的未分類例外不洩漏敏感內容", async () => {
    const f = fixture();
    f.deps.getTokenProvider = () => ({
      async getAccessToken() { throw new Error(PRIVATE_ERROR); }, forget() {},
    });
    await expectResponse(f.deps, "unavailable", 503);
    assert.deepEqual(f.calls.urls, []);
  });

  for (const httpStatus of [401, 403, 500]) {
    it(`Google ${httpStatus} 不外洩錯誤內文、不自動重試`, async () => {
      const f = fixture(); let attempts = 0;
      f.deps.createClient = (connection) => createSheetsTransport(connection, async () => {
        attempts++;
        return Response.json({ error: { message: PRIVATE_ERROR, credential: OFFLINE_ONLY } }, { status: httpStatus });
      });
      await expectResponse(f.deps, httpStatus === 500 ? "read_failed" : "authorization_required", httpStatus === 500 ? 502 : 409);
      assert.equal(attempts, 1);
      assert.deepEqual(f.calls.forgotten, httpStatus === 500 ? [] : [CLUB_A]);
    });
  }

  it("Google 斷線只嘗試一次", async () => {
    const f = fixture(); let attempts = 0;
    f.deps.createClient = (connection) => createSheetsTransport(connection, async () => {
      attempts++; throw new Error(PRIVATE_ERROR);
    });
    await expectResponse(f.deps, "read_failed", 502);
    assert.equal(attempts, 1);
  });

  it("不合法的 Google 回應不當成連線成功", async () => {
    const f = fixture();
    f.deps.createClient = (connection) => createSheetsTransport(connection, async () => Response.json({ private: PRIVATE_ERROR }));
    await expectResponse(f.deps, "read_failed", 502);
  });

  for (const kind of ["empty", "reordered", "extra"] as const) {
    it(`標題 ${kind} 回報 schema_mismatch，且不回傳欄位內容`, async () => {
      const f = fixture();
      f.deps.createClient = (connection) => createSheetsTransport(connection, async () => {
        const columns = [...SHEET_DEFINITIONS[0].columns];
        const values = kind === "empty" ? [] : [kind === "reordered" ? columns.reverse() : [...columns, PRIVATE_ERROR]];
        return Response.json({ range: "offline-range", values });
      });
      await expectResponse(f.deps, "schema_mismatch", 409);
      assert.equal(f.calls.tokens.length, 1);
    });
  }

  it("取得讀取器後成員移到其他社團，不沿用舊社團權限", async () => {
    const f = fixture();
    const connection = await resolveSheetsConnection(headers(), f.deps);
    assert.equal(connection.status, "ready");
    if (connection.status !== "ready") return;
    assert.deepEqual(Object.keys(connection.client), ["readValues"]);
    f.state.actor = { clubId: CLUB_B, role: "member" };
    f.state.binding = { clubId: CLUB_B, spreadsheetId: SHEET_B };
    await assert.rejects(connection.client.readValues("'1. 廠商'!1:1"), (error: unknown) =>
      error instanceof SheetsConnectionError && error.status === "forbidden");
    assert.deepEqual(f.calls.tokens, []);
    assert.deepEqual(f.calls.urls, []);
  });

  it("連線檢查中途撤銷角色，立即停止後續讀取", async () => {
    const f = fixture(); const createClient = f.deps.createClient;
    f.deps.createClient = (connection) => {
      const client = createClient(connection);
      return { async readValues(range) {
        const result = await client.readValues(range);
        f.state.actor!.role = null;
        return result;
      } };
    };
    await expectResponse(f.deps, "forbidden", 403);
    assert.equal(f.calls.urls.length, 1);
  });

  it("綁定已變更，不繼續讀取舊的試算表", async () => {
    const f = fixture(); const connection = await resolveSheetsConnection(headers(), f.deps);
    assert.equal(connection.status, "ready"); if (connection.status !== "ready") return;
    f.state.binding!.spreadsheetId = "offline-replaced-sheet";
    await assert.rejects(connection.client.readValues("'1. 廠商'!1:1"), SheetsConnectionError);
    assert.deepEqual(f.calls.tokens, []);
  });

  it("並行兩個社團時，綁定和 token 始終使用各自可信的社團", async () => {
    const f = fixture();
    f.deps.getCurrentUser = async (h) => ({ clubId: h.get("cookie") === "offline-session-b" ? CLUB_B : CLUB_A, role: "member" });
    f.deps.readBinding = async (clubId) => ({ clubId, spreadsheetId: clubId === CLUB_A ? SHEET_A : SHEET_B });
    f.deps.getTokenProvider = () => ({
      async getAccessToken(clubId) { return `offline-${clubId}`; }, forget() {},
    });
    const observed: string[] = [];
    f.deps.createClient = (connection) => createSheetsTransport(connection, async (input, init) => {
      const url = new URL(String(input)); const id = url.pathname.split("/")[3];
      const token = new Headers(init?.headers).get("Authorization");
      assert.equal(token, `Bearer offline-${id === SHEET_A ? CLUB_A : CLUB_B}`);
      observed.push(id);
      const range = decodeURIComponent(url.pathname.split("/values/")[1]);
      return Response.json({ range, values: [[...SHEET_DEFINITIONS.find((s) => `'${s.title}'!1:1` === range)!.columns]] });
    });
    const results = await Promise.all([
      checkSheetsConnection(headers(), f.deps),
      checkSheetsConnection(new Headers({ cookie: "offline-session-b" }), f.deps),
    ]);
    assert.deepEqual(results, [{ status: "ready" }, { status: "ready" }]);
    assert.equal(observed.filter((id) => id === SHEET_A).length, 5);
    assert.equal(observed.filter((id) => id === SHEET_B).length, 5);
  });
});

describe("Sheets 連線狀態 HTTP 邊界", () => {
  for (const parameter of ["clubId", "spreadsheetId", "accessToken"]) {
    it(`拒絕前端指定 ${parameter}，不解析或回傳該值`, async () => {
      const f = fixture();
      const response = await handleSheetsConnectionStatus(request(`?${parameter}=offline-private`), f.deps);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { status: "invalid_request" });
      assert.equal(f.calls.users, 0);
      assert.deepEqual(f.calls.urls, []);
    });
  }

  it("自報角色、社團、試算表和 token 的 header 不會取得權限", async () => {
    const f = fixture(); f.state.actor = null;
    const response = await handleSheetsConnectionStatus(request("", new Headers({
      "x-club-id": CLUB_A, "x-role": "pr_lead", "x-spreadsheet-id": SHEET_A, authorization: `Bearer ${OFFLINE_ONLY}`,
    })), f.deps);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { status: "not_signed_in" });
    assert.deepEqual(f.calls.bindings, []);
  });

  it("已登入者的偽造 header 也不會切換社團", async () => {
    const f = fixture(); const h = headers(); h.set("x-club-id", CLUB_B); h.set("x-spreadsheet-id", SHEET_B);
    const response = await handleSheetsConnectionStatus(request("", h), f.deps);
    assert.equal(response.status, 200);
    assert.ok(f.calls.bindings.every((id) => id === CLUB_A));
    assert.ok(f.calls.tokens.every((id) => id === CLUB_A));
  });

  it("不接受 POST 或 body 中的連線參數", async () => {
    const f = fixture();
    const response = await handleSheetsConnectionStatus(new Request(request().url, {
      method: "POST", headers: headers(), body: JSON.stringify({ clubId: CLUB_B }),
    }), f.deps);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET");
    assert.equal(f.calls.users, 0);
  });
});
