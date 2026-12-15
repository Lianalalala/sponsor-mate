import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextPath, type OnboardingState } from "./steps.ts";
import { validateProfile } from "./profile.ts";
import { parseInviteEmails } from "./invite.ts";

const lead: OnboardingState = {
  signedIn: true,
  hasProfile: true,
  role: "pr_lead",
  spreadsheetReady: true,
  onboardingDone: true,
  justConnected: false,
};

describe("nextPath：onboarding 下一步", () => {
  it("沒登入 → 歡迎頁", () => assert.equal(nextPath({ ...lead, signedIn: false }), "/onboarding"));
  it("還沒填個人資料 → 個人資料（公關長、組員都一樣）", () => {
    assert.equal(nextPath({ ...lead, hasProfile: false }), "/onboarding/profile");
    assert.equal(nextPath({ ...lead, hasProfile: false, role: "member" }), "/onboarding/profile");
  });
  it("不在任何社團 → 連接社團帳號", () => assert.equal(nextPath({ ...lead, role: null }), "/onboarding/club"));
  it("組員 → 首頁（M8：兩種角色都到 /dashboard），不走公關長的步驟", () =>
    assert.equal(nextPath({ ...lead, role: "member", spreadsheetReady: false, onboardingDone: false }), "/dashboard"));
  it("剛連接完 → 確認社團資料", () =>
    assert.equal(nextPath({ ...lead, justConnected: true, spreadsheetReady: false }), "/onboarding/club/confirm"));
  it("還沒建資料庫 → 建立資料庫", () => assert.equal(nextPath({ ...lead, spreadsheetReady: false }), "/onboarding/database"));
  it("資料庫好了但還沒走完 → 匯入舊資料", () => assert.equal(nextPath({ ...lead, onboardingDone: false }), "/onboarding/import"));
  it("走完 → dashboard", () => assert.equal(nextPath(lead), "/dashboard"));
});

describe("validateProfile：個人資料", () => {
  it("名字必填", () => assert.deepEqual(validateProfile({ displayName: "  " }), { ok: false, field: "displayName", message: "請填名字" }));
  it("職稱、屆數可以空白，空白存成 null；多餘空白會整理", () =>
    assert.deepEqual(validateProfile({ displayName: " 彭 晶晨 ", title: "", cohort: undefined }), {
      ok: true,
      profile: { displayName: "彭 晶晨", title: null, cohort: null },
    }));
  it("太長擋下", () => assert.equal(validateProfile({ displayName: "名".repeat(31) }).ok, false));
  it("看不見的字元擋下", () => assert.equal(validateProfile({ displayName: "Lia​na" }).ok, false));
});

describe("parseInviteEmails：邀請組員", () => {
  it("轉小寫、去重複、略過空欄位", () =>
    assert.deepEqual(parseInviteEmails(["A@x.com", "", "a@x.com ", "b@y.tw"], "me@x.com"), { ok: true, emails: ["a@x.com", "b@y.tw"] }));
  it("格式錯誤擋下", () => assert.equal(parseInviteEmails(["abc"], "me@x.com").ok, false));
  it("不能邀請自己", () => assert.equal(parseInviteEmails(["ME@x.com"], "me@x.com").ok, false));
  it("全部空白要提示", () => assert.equal(parseInviteEmails(["", " "], "me@x.com").ok, false));
});
