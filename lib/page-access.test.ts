import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { homePathFor, pageAccessFor } from "./page-access.ts";

describe("pageAccessFor", () => {
  it("沒登入或不在名單：一律回首頁", () => {
    for (const role of [null, undefined]) {
      assert.deepEqual(pageAccessFor(role, "member"), { allowed: false, redirectTo: "/" });
      assert.deepEqual(pageAccessFor(role, "pr_lead"), { allowed: false, redirectTo: "/" });
    }
  });

  it("組員可以進一般頁，進公關長專用頁會被帶回首頁 /dashboard（仍然不能進）", () => {
    assert.deepEqual(pageAccessFor("member", "member"), { allowed: true });
    assert.deepEqual(pageAccessFor("member", "pr_lead"), { allowed: false, redirectTo: "/dashboard" });
  });

  it("公關長兩種頁都能進", () => {
    assert.deepEqual(pageAccessFor("pr_lead", "member"), { allowed: true });
    assert.deepEqual(pageAccessFor("pr_lead", "pr_lead"), { allowed: true });
  });
});

describe("homePathFor", () => {
  it("M8：兩種角色登入後都到首頁 /dashboard", () => {
    assert.equal(homePathFor("pr_lead"), "/dashboard");
    assert.equal(homePathFor("member"), "/dashboard");
  });
});
