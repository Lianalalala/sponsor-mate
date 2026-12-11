import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { approveReview, reconcileReview, submitForReview } from "../../mail-review/index.ts";
import { serializeDraftVersion } from "../../mail-storage/version-envelope.ts";
import { createRegisteredGmailAdapter } from "../gmail-adapter.ts";
import { deliveryHarness, deliveryRequest, deliverySession } from "./helpers/delivery-fixture.ts";
import { mapSentMailRow, MailRowError } from "../../sheets/mail-row.ts";
const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error("禁止真實 HTTP"); }; });
after(() => { globalThis.fetch = originalFetch; });

describe("D-032 immutable 附件 manifest，儲存位置未定", () => {
  for (const field of ["fileName", "contentType", "byteLength", "sha256", "version", "fileRef"] as const) {
    it(`核准後修改附件 ${field} 會改變 SHA 並使舊核准失效`, async () => {
      const h = deliveryHarness(), before = serializeDraftVersion(h.mail.draft); assert.ok(before.ok);
      const file = h.mail.draft.attachments[0];
      if (field === "version" || field === "fileRef") file[field] = "changed-version-or-reference";
      else if (field === "byteLength") file.metadata!.byteLength++;
      else if (field === "sha256") file.metadata!.sha256 = "0".repeat(64);
      else file.metadata![field] = field === "fileName" ? "另一份.pdf" : "text/plain";
      const after = serializeDraftVersion(h.mail.draft); assert.ok(after.ok); assert.notEqual(after.value.sha256, before.value.sha256);
      const reconciled = reconcileReview(h.mail.review!, h.mail.draft); assert.ok(reconciled.ok); assert.equal(reconciled.review.status, "invalidated");
      assert.ok(!(await h.store.reserveSendAttempt(deliveryRequest, deliverySession)).ok); assert.equal(h.gmailRequests.length, 0);
    });
  }
  for (const field of ["fileName", "contentType", "bytes", "hash", "selfConsistentChangedBytes", "missing", "clubId", "version"] as const) {
    it(`實際載入附件 ${field} 不符 immutable 核准 manifest 時 Gmail 零呼叫`, async () => {
      const h = deliveryHarness(), attempt = await h.reserve();
      const attachments = { async loadVersion(request: Parameters<typeof h.attachments.loadVersion>[0]) {
        if (field === "missing") throw new Error("private missing location");
        const loaded = await h.attachments.loadVersion(request);
        if (field === "fileName") loaded.fileName = "changed.pdf";
        if (field === "contentType") loaded.contentType = "text/plain";
        if (field === "clubId") loaded.clubId = "club-b";
        if (field === "version") loaded.version = "v99";
        if (field === "hash") loaded.sha256 = "0".repeat(64);
        if (field === "bytes" || field === "selfConsistentChangedBytes") {
          loaded.bytes = Buffer.from("different-offline-bytes");
          if (field === "selfConsistentChangedBytes") loaded.sha256 = createHash("sha256").update(loaded.bytes).digest("hex");
        }
        return loaded;
      } };
      const adapter = createRegisteredGmailAdapter({ ...h.deps, attachments });
      const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
      assert.ok(result.ok); assert.equal(result.value.status, "unknown");
      assert.equal(h.gmailRequests.length, 0); assert.equal(h.tokenCalls.length, 0);
    });
  }
  it("舊版僅有檔名／參照的附件不悄悄略過，也不能補 metadata 後沿用舊核准", async () => {
    const h = deliveryHarness(), draft = structuredClone(h.mail.draft);
    for (const file of draft.attachments) delete file.metadata;
    const actor = { id: "fixture-reviewer-club-a", clubId: "club-a", canSubmitForReview: true, canApprove: true };
    const submitted = submitForReview(draft, actor, "2026-12-11T11:00:00+08:00"); assert.ok(submitted.ok);
    const approved = approveReview(submitted.review, draft, actor, "2026-12-11T11:01:00+08:00"); assert.ok(approved.ok);
    const serialized = serializeDraftVersion(draft); assert.ok(serialized.ok);
    const version = { ...h.mail.currentVersion, sha256: serialized.value.sha256 };
    Object.assign(h.mail, { draft, review: approved.review, currentVersion: version, approvedVersion: version });
    const { result } = await h.send(); assert.ok(result.ok); assert.equal(result.value.status, "unknown");
    assert.equal(h.gmailRequests.length, 0); assert.equal(h.tokenCalls.length, 0);
  });
  for (const field of ["source", "revision", "digest", "club"] as const) {
    it(`Dispatch ${field} 與可信 immutable／approved 索引不符時拒絕`, async () => {
      const h = deliveryHarness(), attempt = await h.reserve();
      const adapter = createRegisteredGmailAdapter({ ...h.deps, store: { ...h.store,
        async takeSendAttemptForDispatch(...args) {
          const r = await h.store.takeSendAttemptForDispatch(...args); if (!r.ok) return r;
          const value = structuredClone(r.value);
          if (field === "source") Object.assign(value, { source: "current_mutable_draft" });
          if (field === "revision") Object.assign(value.approvedVersion, { draftRevision: "other-revision" });
          if (field === "digest") Object.assign(value.approvedVersion, { sha256: "0".repeat(64) });
          if (field === "club") Object.assign(value.version, { clubId: "club-b" });
          return { ...r, value };
        },
      } });
      await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); assert.equal(h.gmailRequests.length, 0);
    });
  }
  it("④附件索引也須與核准 manifest 相同，不可只比對版本參照", async () => {
    const h = deliveryHarness(), { attempt } = await h.send(), snapshot = h.jobs.get(attempt.id)!.snapshot;
    for (const change of [{ fileName: "other.pdf" }, { contentType: "text/plain" }, { byteLength: 1 }, { sha256: "0".repeat(64) }]) {
      assert.throws(() => mapSentMailRow({ ...snapshot, attachmentVersions: snapshot.attachmentVersions.map(v => ({ ...v, ...change })) }), MailRowError);
    }
  });
});
