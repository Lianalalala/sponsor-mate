import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pathAfterDanger } from "../after-danger.ts";

describe("危險區域完成後去哪裡", () => {
  it("重設社團：交給 /start 帶到 onboarding，不回 Landing 頁", () => assert.equal(pathAfterDanger("club_reset"), "/start"));
  it("刪除帳號：回 Landing 頁", () => assert.equal(pathAfterDanger("account_deleted"), "/"));
});
