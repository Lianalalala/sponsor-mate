import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildReviewDraft, checkEdit, deserialize, driveFileIdFromLink, serialize } from "./compose.ts";

const source = {
  draftId: "11111111-1111-4111-8111-111111111111",
  clubId: "22222222-2222-4222-8222-222222222222",
  revision: 1,
  vendor: { id: "V-0001", name: "全家便利商店", email: "pr@family.com" },
  event: { id: "E-0001", name: "耶誕晚會", date: "2026-12-24" },
  proposal: { fileId: "abcDEF_123", version: "v2" },
  subject: "【台大熱舞社】耶誕晚會贊助邀請",
  body: "您好，……",
};

describe("草稿組成與存取", () => {
  it("企劃書當附件，收件人是廠商 Email", () => {
    const d = buildReviewDraft(source);
    assert.deepEqual(d.to, ["pr@family.com"]);
    assert.deepEqual(d.attachments, [{ fileRef: "abcDEF_123", version: "v2" }]);
    assert.equal(d.revision, "1");
  });
  it("沒有 Email 的廠商：收件人空的（寄不出去，但可以先寫草稿）", () =>
    assert.deepEqual(buildReviewDraft({ ...source, vendor: { ...source.vendor, email: null } }).to, []));
  it("存進去再讀出來一樣；指紋或歸屬不符就讀不出來", () => {
    const d = buildReviewDraft(source);
    const row = serialize(d);
    assert.deepEqual(deserialize(row, { draftId: source.draftId, clubId: source.clubId, revision: 1 }), d);
    assert.equal(deserialize({ ...row, digest: "0".repeat(64) }, { draftId: source.draftId, clubId: source.clubId, revision: 1 }), null);
    assert.equal(deserialize(row, { draftId: source.draftId, clubId: source.clubId, revision: 2 }), null);
  });
  it("Drive 連結取出檔案 ID", () => {
    assert.equal(driveFileIdFromLink("https://drive.google.com/file/d/1AbC_d-9/view?usp=drivesdk"), "1AbC_d-9");
    assert.equal(driveFileIdFromLink("https://example.com"), null);
  });
  it("修改檢查：主旨不能換行、不能空白", () => {
    assert.deepEqual(checkEdit("a\nb", "內文"), { ok: true, subject: "a b", body: "內文" });
    assert.equal(checkEdit("", "x").ok, false);
    assert.equal(checkEdit("x", " ").ok, false);
  });
});
