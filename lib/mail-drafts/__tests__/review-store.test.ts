import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createFakeDb, type RecordedQuery } from "../../__tests__/helpers/fake-db.ts";
import { cleanRejectNote, rejectDraft, submitDraft } from "../review-store.ts";

const D1 = "11111111-1111-4111-8111-111111111111";

function db(opts: { current?: number; approved?: number | null; last?: { action: string; revision: number } | null; send?: string | null }) {
  return createFakeDb((q: RecordedQuery) => {
    if (q.sql.startsWith('select "current_revision", "approved_revision" from "mail_draft"')) return [{ current_revision: opts.current ?? 1, approved_revision: opts.approved ?? null }];
    if (q.sql.startsWith('select "digest" from "mail_draft_revision"')) return [{ digest: "a".repeat(64) }];
    if (q.sql.startsWith('select "status" from "mail_send_attempt"')) return opts.send ? [{ status: opts.send }] : [];
    if (q.sql.startsWith('select "action", "revision" from "mail_review_event"')) return opts.last ? [opts.last] : [];
    return [];
  });
}
const inserted = (queries: RecordedQuery[]) => queries.filter((q) => q.sql.startsWith('insert into "mail_review_event"'));

describe("送審與退回（mail_review_event 只新增）", () => {
  it("送審：寫一筆 submit（目前版本＋指紋）", async () => {
    const { db: d, queries, transactions } = db({});
    await submitDraft(d, { clubId: "club-1", draftId: D1, revision: 1, actor: "wang@example.invalid" });
    assert.equal(inserted(queries).length, 1);
    assert.ok(inserted(queries)[0].parameters.includes("submit"));
    assert.deepEqual(transactions, ["begin", "commit"]);
  });
  it("同一版重複送審不會多寫一筆；版本對不上、已寄出、已核准都擋下", async () => {
    const again = db({ last: { action: "submit", revision: 1 } });
    await submitDraft(again.db, { clubId: "club-1", draftId: D1, revision: 1, actor: "w" });
    assert.equal(inserted(again.queries).length, 0);
    await assert.rejects(submitDraft(db({ current: 2 }).db, { clubId: "club-1", draftId: D1, revision: 1, actor: "w" }), /改過/);
    await assert.rejects(submitDraft(db({ send: "sent" }).db, { clubId: "club-1", draftId: D1, revision: 1, actor: "w" }), /寄出/);
    await assert.rejects(submitDraft(db({ approved: 1 }).db, { clubId: "club-1", draftId: D1, revision: 1, actor: "w" }), /核准/);
  });
  it("退回：只能退回送審中的目前版本，帶原因", async () => {
    const ok = db({ last: { action: "submit", revision: 1 } });
    await rejectDraft(ok.db, { clubId: "club-1", draftId: D1, revision: 1, actor: "lead@example.invalid", note: "補上日期" });
    assert.ok(inserted(ok.queries)[0].parameters.includes("reject"));
    assert.ok(inserted(ok.queries)[0].parameters.includes("補上日期"));
    await assert.rejects(rejectDraft(db({}).db, { clubId: "club-1", draftId: D1, revision: 1, actor: "l", note: "x" }), /不在送審中/);
  });
  it("退回原因：去掉換行、不能空白、最多 200 字", () => {
    assert.equal(cleanRejectNote("  請補上\n活動日期 "), "請補上 活動日期");
    assert.equal(cleanRejectNote("   "), null);
    assert.equal(cleanRejectNote("字".repeat(201)), null);
    assert.equal(cleanRejectNote(3), null);
  });
});
