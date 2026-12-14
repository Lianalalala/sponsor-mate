import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { missingRequired, needsDeadlineHint, PROPOSAL_UPLOAD_MAX_BYTES, proposalSizeError } from "./form-check.ts";

describe("missingRequired：必填沒補完不能建立", () => {
  const full = { name: "耶誕舞會", date: "2026-12-24", deadline: "2026-12-10" };
  it("名稱、日期都有 → 可以建立", () => assert.deepEqual(missingRequired(full), []));
  it("缺名稱 → 不能建立", () => assert.deepEqual(missingRequired({ ...full, name: "  " }), ["name"]));
  it("缺日期 → 不能建立", () => assert.deepEqual(missingRequired({ ...full, date: "" }), ["date"]));
  it("兩個都缺 → 兩個都列出", () => assert.deepEqual(missingRequired({ name: "", date: "", deadline: "" }), ["name", "date"]));
  it("招商截止日空白 → 仍可建立，但要提醒", () => {
    const values = { ...full, deadline: "" };
    assert.deepEqual(missingRequired(values), []);
    assert.equal(needsDeadlineHint(values), true);
    assert.equal(needsDeadlineHint(full), false);
  });
});

describe("proposalSizeError：上傳大小（Vercel body 上限 4.5 MB）", () => {
  it("4 MB 以內可以", () => assert.equal(proposalSizeError(PROPOSAL_UPLOAD_MAX_BYTES), null));
  it("超過 4 MB 擋下並提示壓縮", () => assert.match(proposalSizeError(PROPOSAL_UPLOAD_MAX_BYTES + 1) ?? "", /壓縮/));
});
