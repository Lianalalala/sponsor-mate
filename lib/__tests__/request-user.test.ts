// M2：同一個 request 多次取得登入者，Session 與成員名單各只查 1 次；不同 request 各查各的。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createRequestUserLoader, getCurrentUser, type SessionReader } from "../current-member.ts";
import { createMemoryDirectory } from "../members.ts";

const CLUB = "11111111-1111-4111-8111-111111111111";
const ENV_KEYS = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "DATABASE_URL"];

function withAuthEnv() {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) process.env[k] = "test-value";
  return () => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
}

function harness() {
  const directory = createMemoryDirectory([{ email: "lead@example.com", clubId: CLUB, role: "pr_lead" }]);
  let sessions = 0;
  const readSession: SessionReader = async () => {
    sessions++;
    return { user: { id: "u1", email: "lead@example.com", name: "王小明", emailVerified: true } };
  };
  const loader = createRequestUserLoader((h) => getCurrentUser(h, directory, readSession));
  return { directory, loader, sessions: () => sessions };
}

describe("每個 request 只查一次登入者（createRequestUserLoader）", () => {
  it("同一個 request 呼叫 5 次：Session 查 1 次、成員名單查 1 次", async () => {
    const restore = withAuthEnv();
    try {
      const h = harness();
      const request = {};
      const headers = new Headers({ cookie: "fixture" });
      // 模擬 layout 側邊欄、requireRole、頁面內容同時要登入者
      const users = await Promise.all([1, 2, 3, 4, 5].map(() => h.loader(request, headers)));
      assert.equal(h.sessions(), 1);
      assert.equal(h.directory.queries.length, 1);
      for (const u of users) assert.equal(u?.role, "pr_lead");
    } finally {
      restore();
    }
  });

  it("不同 request 不共用結果（換人、撤權會馬上生效）", async () => {
    const restore = withAuthEnv();
    try {
      const h = harness();
      await h.loader({}, new Headers());
      await h.loader({}, new Headers());
      assert.equal(h.sessions(), 2);
      assert.equal(h.directory.queries.length, 2);
    } finally {
      restore();
    }
  });

  it("查詢失敗不會被快取：同一個 request 再呼叫會重查", async () => {
    let calls = 0;
    const loader = createRequestUserLoader(async () => {
      calls++;
      if (calls === 1) throw new Error("暫時連不上");
      return null;
    });
    const request = {};
    await assert.rejects(loader(request, new Headers()));
    assert.equal(await loader(request, new Headers()), null);
    assert.equal(calls, 2);
  });
});
