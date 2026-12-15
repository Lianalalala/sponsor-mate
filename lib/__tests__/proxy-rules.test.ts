import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { connectResultPath, legacyResultPath, provisionResultPath } from "../onboarding/result-redirect.ts";
import { needsSession, optimisticRedirect, proxyRedirect } from "../proxy-rules.ts";

describe("proxy 樂觀檢查（optimisticRedirect）", () => {
  it("登入後頁面沒有 session cookie → /onboarding", () => {
    assert.equal(optimisticRedirect("/dashboard", new Headers()), "/onboarding");
    assert.equal(optimisticRedirect("/workspace/vendors", new Headers()), "/onboarding");
  });

  it("有 session cookie → 放行給頁面做完整檢查", () => {
    const h = new Headers({ cookie: "better-auth.session_token=abc.def" });
    assert.equal(optimisticRedirect("/dashboard", h), null);
    const secure = new Headers({ cookie: "__Secure-better-auth.session_token=abc.def" });
    assert.equal(optimisticRedirect("/tasks", secure), null);
  });

  it("公開頁面不管", () => {
    for (const p of ["/", "/login", "/onboarding", "/start", "/api/agent", "/dashboards-fake"]) assert.equal(needsSession(p), false, p);
  });
});

describe("舊結果網址（F3：在 proxy 先轉址，Landing 頁不會先畫出來）", () => {
  const go = (path: string, cookie = "") => proxyRedirect(new URL(path, "https://example.test"), new Headers(cookie ? { cookie } : {}));

  it("/?connect=ok → /start?connect=ok", () => {
    assert.equal(go("/?connect=ok"), "/start?connect=ok");
  });
  it("/?connect_error=… → 連接社團帳號那一頁顯示原因", () => {
    assert.equal(go("/?connect_error=missing_scopes"), "/onboarding/club?connect_error=missing_scopes");
  });
  it("/?sheet=… 與 /?sheet_error=… → 建立資料庫那一頁", () => {
    assert.equal(go("/?sheet=ready"), "/onboarding/database?sheet=ready");
    assert.equal(go("/?sheet_error=forbidden"), "/onboarding/database?sheet_error=forbidden");
  });
  it("代碼會重新編碼，不會被塞進其他參數", () => {
    assert.equal(go("/?connect_error=a%26next%3Dhttps%3A%2F%2Fevil"), "/onboarding/club?connect_error=a%26next%3Dhttps%3A%2F%2Fevil");
  });
  it("一般的 / 與其他頁面不受影響", () => {
    assert.equal(go("/"), null);
    assert.equal(go("/?utm_source=x"), null);
    assert.equal(go("/login?connect=ok"), null);
    assert.equal(legacyResultPath("/onboarding", new URLSearchParams("sheet=ready")), null);
  });
  it("仍保留樂觀檢查", () => {
    assert.equal(go("/dashboard"), "/onboarding");
    assert.equal(go("/dashboard", "better-auth.session_token=abc.def"), null);
  });
  it("新的導向路徑都不是「/」", () => {
    for (const path of [connectResultPath({ ok: true }), connectResultPath({ error: "x" }), provisionResultPath({ status: "ready" }), provisionResultPath({ error: "x" })]) {
      assert.notEqual(new URL(path, "https://example.test").pathname, "/");
    }
  });
});
