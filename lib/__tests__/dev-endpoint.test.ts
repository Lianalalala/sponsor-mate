import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { checkDevEndpoint, neonEndpointOf } from "../db/dev-endpoint.ts";

// 測試用的假連線字串，不是任何真的資料庫
const POOLED = "postgresql://u:p@ep-fake-dev-111111-pooler.c-2.us-east-1.aws.neon.tech/db?sslmode=require";
const DIRECT = "postgresql://u:p@ep-fake-dev-111111.c-2.us-east-1.aws.neon.tech/db";
const OTHER = "postgresql://u:p@ep-fake-main-222222-pooler.c-2.us-east-1.aws.neon.tech/db";

describe("neonEndpointOf", () => {
  it("去掉 -pooler，直連和 pooler 拿到同一個名稱", () => {
    assert.equal(neonEndpointOf(POOLED), "ep-fake-dev-111111");
    assert.equal(neonEndpointOf(DIRECT), "ep-fake-dev-111111");
  });
  it("不是 Neon 或格式壞掉回 null", () => {
    assert.equal(neonEndpointOf("postgresql://u:p@localhost:5432/db"), null);
    assert.equal(neonEndpointOf("not a url"), null);
  });
});

describe("checkDevEndpoint", () => {
  it("沒設定 DEV_DB_ENDPOINT 時不放行", () => {
    assert.deepEqual(checkDevEndpoint(POOLED, undefined), { ok: false, reason: "no_hint", endpoint: "ep-fake-dev-111111" });
    assert.equal(checkDevEndpoint(POOLED, "  ").ok, false);
  });
  it("連到別的 endpoint（例如 main）時不放行", () => {
    const r = checkDevEndpoint(OTHER, "ep-fake-dev-111111");
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.reason, "mismatch");
  });
  it("相符時放行；hint 寫成 -pooler 也可以", () => {
    assert.deepEqual(checkDevEndpoint(POOLED, "ep-fake-dev-111111"), { ok: true, endpoint: "ep-fake-dev-111111" });
    assert.equal(checkDevEndpoint(DIRECT, "ep-fake-dev-111111-pooler").ok, true);
  });
  it("不是 Neon 時不放行", () => {
    assert.equal(checkDevEndpoint("postgresql://u:p@localhost/db", "ep-x").ok, false);
  });
});
