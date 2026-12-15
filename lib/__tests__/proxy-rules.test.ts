import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { needsSession, optimisticRedirect } from "../proxy-rules.ts";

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
