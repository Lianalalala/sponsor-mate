import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { approveReview, submitForReview } from "../../mail-review/index.ts";
import { serializeDraftVersion } from "../../mail-storage/version-envelope.ts";
import { evaluateAttemptQuota, evaluateDailyQuota, type AttemptQuotaSnapshot } from "../../rules/daily-limit.ts";
import { deliveryHarness, deliveryRequest, deliverySession, type DeliveryHarness } from "./helpers/delivery-fixture.ts";
import { fakeMailKey, fakeQuotaKey } from "./helpers/fake-attempt-adapter.ts";
const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error("禁止真實 HTTP"); }; });
after(() => { globalThis.fetch = originalFetch; });

function addDraft(h: DeliveryHarness, id: string) {
  const draft = structuredClone(h.mail.draft); draft.id = id;
  const preSend = structuredClone(h.mail.preSend);
  for (const link of preSend.evidence!.links) link.draftId = id;
  const actor = { id: "fixture-reviewer-club-a", clubId: "club-a", canSubmitForReview: true, canApprove: true };
  const submitted = submitForReview(draft, actor, "2026-12-11T11:00:00+08:00"); assert.ok(submitted.ok);
  const approved = approveReview(submitted.review, draft, actor, "2026-12-11T11:01:00+08:00"); assert.ok(approved.ok);
  const encoded = serializeDraftVersion(draft); assert.ok(encoded.ok);
  const version = { clubId: draft.clubId, draftId: id, draftRevision: draft.revision, sha256: encoded.value.sha256 };
  h.state.mails.set(fakeMailKey("club-a", id), { ...h.mail, draft, preSend, review: approved.review, currentVersion: version, approvedVersion: version });
  return { requestId: `fixture-request-${id}`, draftId: id, expectedRevision: draft.revision };
}

describe("D-033 已確認：同草稿未決、額度與資料完整性分開", () => {
  it("A unknown 占一格且禁止重送A，另一已核准B仍可寄送", async () => {
    const h = deliveryHarness(); h.gmail.respond = async () => { throw new Error("offline ambiguous network"); };
    const { attempt, result } = await h.send(); assert.ok(result.ok); assert.equal(result.value.status, "unknown");
    assert.deepEqual(await h.store.reserveSendAttempt({ ...deliveryRequest, requestId: "new-request-same-a" }, deliverySession), { ok: false, code: "attempt_pending" });
    const request = addDraft(h, "another-draft");
    const b = await h.store.reserveSendAttempt(request, deliverySession); assert.ok(b.ok);
    h.gmail.respond = async () => Response.json({ id: "fixture-b-api-id" });
    const sent = await h.adapter.sendRegisteredAttempt({ attemptId: b.value.id }, deliverySession);
    assert.ok(sent.ok); assert.equal(sent.value.status, "sent");
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "unknown"); assert.equal(h.gmailRequests.length, 2);
  });
  it("29既有＋1 unknown 已滿30，其他草稿仍須阻擋", async () => {
    const h = deliveryHarness(); h.state.otherQuota.set(fakeQuotaKey("club-a", "2026-12-11"), 29);
    h.gmail.respond = async () => { throw new Error("offline timeout"); }; await h.send();
    assert.deepEqual(await h.store.reserveSendAttempt(addDraft(h, "quota-full-b"), deliverySession), { ok: false, code: "quota_full" });
    assert.equal(h.gmailRequests.length, 1);
  });
  it("confirmed_not_sent 釋放額度、保留核准；只接受新的明確請求，無自動寄送", async () => {
    const h = deliveryHarness(); h.state.otherQuota.set(fakeQuotaKey("club-a", "2026-12-11"), 29);
    h.gmail.respond = async () => { throw new Error("offline timeout"); };
    const { attempt } = await h.send(), before = structuredClone(h.mail.review);
    const resolved = await h.store.resolveUnknownAttempt({ attemptId: attempt.id, conclusion: "confirmed_not_sent" }, deliverySession);
    assert.ok(resolved.ok); assert.equal(resolved.value.status, "failed"); assert.equal(resolved.value.resolution?.conclusion, "confirmed_not_sent");
    assert.equal(resolved.value.gmailMessageId, null); assert.deepEqual(h.mail.review, before); assert.equal(h.mail.review?.status, "approved");
    assert.deepEqual(await h.store.reserveSendAttempt(deliveryRequest, deliverySession), { ok: false, code: "duplicate_request" });
    assert.ok((await h.store.reserveSendAttempt({ ...deliveryRequest, requestId: "explicit-human-new-request" }, deliverySession)).ok);
    assert.equal(h.gmailRequests.length, 1);
  });
  it("新請求仍重查停止聯絡；人工未寄出不等於重新 Dispatch 授權", async () => {
    const h = deliveryHarness(); h.gmail.respond = async () => { throw new Error("offline timeout"); };
    const { attempt } = await h.send(); await h.store.resolveUnknownAttempt({ attemptId: attempt.id, conclusion: "confirmed_not_sent" }, deliverySession);
    h.mail.vendor!.stopContact.value = true;
    assert.deepEqual(await h.store.reserveSendAttempt({ ...deliveryRequest, requestId: "explicit-blocked-request" }, deliverySession), { ok: false, code: "guards" });
    assert.equal(h.gmailRequests.length, 1);
  });
  it("人工未寄出後原次遲到成功保留衝突，不覆寫 failed、不建Outbox", async () => {
    const h = deliveryHarness(), attempt = await h.reserve();
    const taken = await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, deliverySession); assert.ok(taken.ok);
    assert.ok((await h.store.beginGmailHttp(taken.value.execution, deliverySession)).ok);
    await h.store.markSendUnknown(taken.value.execution, "timeout");
    const resolved = await h.store.resolveUnknownAttempt({ attemptId: attempt.id, conclusion: "confirmed_not_sent" }, deliverySession); assert.ok(resolved.ok);
    assert.deepEqual(await h.store.markSendSent(taken.value.execution, { kind: "gmail_sent", gmailMessageId: "fixture-late-api-id" }), { ok: false, code: "resolution_conflict" });
    assert.deepEqual(h.state.attempts.get(attempt.id)!.record, resolved.value); assert.equal(h.state.conflicts?.length, 1); assert.equal(h.jobs.size, 0);
  });
  it("人工確認已寄出不虛構 Gmail API ID，仍占額度並阻擋同草稿", async () => {
    const h = deliveryHarness(); h.gmail.respond = async () => { throw new Error("offline timeout"); }; const { attempt } = await h.send();
    const resolved = await h.store.resolveUnknownAttempt({ attemptId: attempt.id, conclusion: "confirmed_sent" }, deliverySession);
    assert.ok(resolved.ok); assert.equal(resolved.value.status, "sent"); assert.equal(resolved.value.gmailMessageId, null);
    assert.deepEqual(await h.store.reserveSendAttempt({ ...deliveryRequest, requestId: "cannot-resend-manual-sent" }, deliverySession), { ok: false, code: "already_sent" });
  });
  it("可信 Attempt 快照不與④雙算；真實資料異常仍須阻擋", () => {
    const quota: AttemptQuotaSnapshot = { source: "mail_send_attempt", clubId: "club-a", date: "2026-12-11", used: 1, complete: true };
    const mail = { id: "fixture-mail", clubId: "club-a", correspondenceId: "fixture-relation", eventId: "fixture-event",
      direction: "寄出" as const, kind: "首次邀約" as const, status: "成功" as const, sentAt: "2026-12-11T11:00:00+08:00", gmailMessageId: "fixture-api-id" };
    const input = { clubId: "club-a", now: "2026-12-11T12:00:00+08:00", attemptQuota: quota, mails: [mail] };
    const result = evaluateDailyQuota(input); assert.equal(result.used, 1); assert.equal(result.remaining, 29); assert.equal(result.shouldPause, false);
    assert.equal(evaluateDailyQuota({ ...input, mails: [{ ...mail, gmailMessageId: null }] }).shouldPause, true);
    for (const invalid of [null, { ...quota, complete: false }, { ...quota, clubId: "club-b" }, { ...quota, used: NaN }]) {
      assert.equal(evaluateAttemptQuota({ ...input, quota: invalid }).status, "unconfirmed");
    }
  });
});
