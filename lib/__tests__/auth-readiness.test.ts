import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUTH_REQUIRED_ENV, inspectAuthEnvironment, inspectAuthTables } from "../auth-readiness.ts";
import { handleAuthHttp } from "../auth-http.ts";

const env = { BETTER_AUTH_SECRET: "offline-secret-only-".repeat(3), BETTER_AUTH_URL: "https://sponsor-mate.vercel.app",
  GOOGLE_CLIENT_ID: "offline-client", GOOGLE_CLIENT_SECRET: "offline-placeholder", DATABASE_URL: "postgresql://example.invalid/offline" };
describe("登入設定與 metadata 安全診斷（不連線）", () => {
  it("五個設定逐一回存在性，結果不包含任何值或主機", () => {
    const report = inspectAuthEnvironment(env, "https://sponsor-mate.vercel.app");
    assert.equal(report.configured, true); assert.equal(report.checks.originMatches, true);
    assert.equal(report.variables.length, 5);
    for (const value of Object.values(env)) assert.equal(JSON.stringify(report).includes(value), false);
  });
  for (const name of AUTH_REQUIRED_ENV) {
    it(`${name}缺漏／空白時精確辨認，不能猜測其他欄位缺失`, () => {
      const report = inspectAuthEnvironment({ ...env, [name]: "  " });
      assert.equal(report.configured, false);
      assert.deepEqual(report.variables.filter(v => !v.present).map(v => v.name), [name]);
    });
  }
  it("錯誤URL／內含憑證URL只回布林，不將值反射進結果", () => {
    const report = inspectAuthEnvironment({ ...env, BETTER_AUTH_URL: "https://private:private@example.invalid/path", DATABASE_URL: "invalid-private-value" }, "https://sponsor-mate.vercel.app");
    assert.equal(report.checks.originValid, false); assert.equal(report.checks.originMatches, false);
    assert.equal(report.checks.databaseUrlValid, false); assert.ok(!JSON.stringify(report).includes("private"));
  });
  it("資料表存在與缺表有區別，僅代表metadata而非登入E2E", () => {
    assert.equal(inspectAuthTables(["user", "session", "account", "verification"]).status, "tables_present");
    const report = inspectAuthTables(["user"]);
    assert.equal(report.status, "missing_tables"); assert.equal(report.tables.filter(t => !t.present).length, 3);
  });
});
describe("正式 Auth Route 共用安全邊界", () => {
  it("未設定時503／no-store，不呼叫Auth或資料庫，也不公開缺少的Secret名稱／值", async () => {
    const response = await handleAuthHttp(new Request("https://example.invalid/api/auth/get-session"), {
      configured: () => false, handle: async () => { assert.fail("不可建立Auth"); },
    });
    assert.equal(response.status, 503); assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal((await response.json()).code, "AUTH_NOT_CONFIGURED");
  });
  for (const failure of ["throw", "response"] as const) {
    it(`${failure}的DB／OAuth原始錯誤不送前端、不自動重試`, async () => {
      let calls = 0;
      const response = await handleAuthHttp(new Request("https://example.invalid/api/auth/sign-in/social", { method: "POST" }), {
        configured: () => true, handle: async () => { calls++; if (failure === "throw") throw new Error("offline private SQL credential"); return Response.json({ raw: "offline private SQL credential" }, { status: 500 }); },
      });
      assert.equal(calls, 1); assert.equal(response.status, 503);
      const body = await response.text(); assert.ok(body.includes("AUTH_SERVICE_UNAVAILABLE")); assert.ok(!body.includes("private"));
    });
  }
  it("OAuth導向與多個Session Cookie保留；仍強制private/no-store", async () => {
    const original = new Response(null, { status: 302, headers: { Location: "https://accounts.google.com/offline", Vary: "Origin" } });
    original.headers.append("Set-Cookie", "offline-a=one; HttpOnly; Secure; SameSite=Lax");
    original.headers.append("Set-Cookie", "offline-b=two; HttpOnly; Secure; SameSite=Lax");
    const response = await handleAuthHttp(new Request("https://example.invalid/api/auth/callback/google"), { configured: () => true, handle: async () => original });
    assert.equal(response.status, 302); assert.equal(response.headers.get("Location"), "https://accounts.google.com/offline");
    assert.equal(response.headers.getSetCookie().length, 2); assert.equal(response.headers.get("Vary"), "Origin, Cookie");
  });
  it("授權拒絕與Session null原樣傳遞，不假冒登入成功", async () => {
    for (const status of [200, 401, 403]) {
      const response = await handleAuthHttp(new Request("https://example.invalid/api/auth/get-session"), {
        configured: () => true, handle: async () => Response.json(null, { status }),
      });
      assert.equal(response.status, status); assert.equal(await response.json(), null);
    }
  });
});
