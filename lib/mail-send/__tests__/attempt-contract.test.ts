import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { approveReview, submitForReview, type ReviewDraft } from "../../mail-review/index.ts";
import { serializeDraftVersion } from "../../mail-storage/version-envelope.ts";
import { checkMailSendPreflight, type MailSendPreflightResult } from "../preflight.ts";
import { checkAttemptReservation } from "../attempt-checks.ts";
import type {
  AttemptTransactionSnapshot, CurrentAttemptActor, CurrentAttemptMail, MailSendAttempt, RegisteredGmailAdapter,
  RegisteredMailDispatch, SendAttemptErrorCode,
  SendAttemptExecution, SendAttemptResult,
} from "../attempts.ts";
import { mailFixture, type Mutable } from "./helpers/mail-fixture.ts";
import { createFakeAttemptAdapter, fakeMailKey, fakeQuotaKey, type FakeAttemptState } from "./helpers/fake-attempt-adapter.ts";

const NOW = "2026-12-10T14:00:00+08:00";
const session = { sessionId: "fixture-session-a" };
const leadSession = { sessionId: "fixture-lead-a" };
const foreignSession = { sessionId: "fixture-lead-b" };
const request = { requestId: "request-1", draftId: "draft-a", expectedRevision: "draft-v1" };

function currentMail(draftId = "draft-a", clubId = "club-a", revision = "draft-v1"): Mutable<CurrentAttemptMail> {
  const base = mailFixture(); base.draft.id = draftId; base.draft.clubId = clubId; base.draft.revision = revision;
  for (const evidence of base.preSend.evidence!.links) { evidence.draftId = draftId; evidence.draftRevision = revision; }
  base.vendor!.clubId = clubId;
  const reviewer = { id: `fixture-reviewer-${clubId}`, clubId, canSubmitForReview: true, canApprove: true };
  const submitted = submitForReview(base.draft, reviewer, "2026-12-01T10:00:00+08:00"); assert.ok(submitted.ok);
  const approved = approveReview(submitted.review, base.draft, reviewer, "2026-12-01T10:01:00+08:00"); assert.ok(approved.ok);
  const version = serializeDraftVersion(base.draft); assert.ok(version.ok);
  const index = { clubId, draftId, draftRevision: base.draft.revision, sha256: version.value.sha256 };
  return structuredClone<CurrentAttemptMail>({ draft: base.draft, review: approved.review, currentVersion: index,
    approvedVersion: { ...index }, vendor: base.vendor, preSend: base.preSend }) as Mutable<CurrentAttemptMail>;
}

function harness() {
  const mail = currentMail();
  const member = { active: true, actor: { id: "fixture-member-a", clubId: "club-a", role: "member" as const,
    canSend: true, canReadAttempts: true } };
  const lead = { active: true, actor: { id: "fixture-lead-a", clubId: "club-a", role: "pr_lead" as const,
    canSend: true, canReadAttempts: true } };
  const foreign = { active: true, actor: { id: "fixture-lead-b", clubId: "club-b", role: "pr_lead" as const,
    canSend: true, canReadAttempts: true } };
  const state: FakeAttemptState = { at: NOW, quotaComplete: true, attempts: new Map(), otherQuota: new Map(), verifiedRejections: new Map(),
    sessions: new Map<string, { active: boolean; actor: CurrentAttemptActor }>([
      [session.sessionId, member], [leadSession.sessionId, lead], [foreignSession.sessionId, foreign]]),
    mails: new Map([[fakeMailKey("club-a", "draft-a"), mail], [fakeMailKey("club-b", "draft-b"), currentMail("draft-b", "club-b")]]) };
  return { state, mail, member, lead, foreign, store: createFakeAttemptAdapter(state) };
}
type Harness = ReturnType<typeof harness>;
function value<T>(result: SendAttemptResult<T>): T { assert.ok(result.ok); return result.value; }
function denied<T>(result: SendAttemptResult<T>, code?: SendAttemptErrorCode) {
  assert.ok(!result.ok); if (code) assert.equal(result.code, code);
  assert.deepEqual(Object.keys(result).sort(), ["code", "ok"]);
}
async function reserved(h: Harness) { return value(await h.store.reserveSendAttempt(request, session)); }
async function dispatched(h: Harness) {
  const attempt = await reserved(h);
  const dispatch = value(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session));
  value(await h.store.beginGmailHttp(dispatch.execution, session));
  return { attempt, dispatch };
}
function addSecondDraft(h: Harness) { h.state.mails.set(fakeMailKey("club-a", "draft-second"), currentMail("draft-second")); }

describe("D-033 離線作業契約：記憶體 Fake，不是 Neon E2E", () => {
  it("缺少逐封核准，前端 approved／prechecked 自報也不能登記", async () => {
    const h = harness(); h.mail.review = null;
    denied(await h.store.reserveSendAttempt({ ...request, approved: true, prechecked: true } as typeof request, session), "guards");
    assert.equal(h.state.attempts.size, 0);
  });

  it("草稿修改後舊核准不能登記，還原內容也不能復活已失效審核", async () => {
    const h = harness(); h.mail.draft.body += "changed";
    denied(await h.store.reserveSendAttempt(request, session), "guards");
    h.mail.draft.body = mailFixture().draft.body;
    assert.ok(h.mail.review?.status === "approved");
    h.mail.review = { ...h.mail.review, status: "invalidated", invalidationReason: "draft_changed" };
    denied(await h.store.reserveSendAttempt(request, session), "guards");
    assert.equal(h.state.attempts.size, 0);
  });

  it("目前草稿 revision 不符時拒絕，不能靠前端提供新核准覆蓋", async () => {
    const h = harness(); h.mail.draft.revision = "draft-v2";
    denied(await h.store.reserveSendAttempt(request, session), "version_conflict");
  });

  it("Preflight 通過後仍重查 E02，不能拿舊的 prechecked 登記", async () => {
    const h = harness();
    const preflight = checkMailSendPreflight({ source: "trusted_server", actor: h.member.actor,
      draft: h.mail.draft, review: h.mail.review, vendor: h.mail.vendor, preSend: h.mail.preSend,
      quota: { source: "mail_send_attempt", clubId: "club-a", date: "2026-12-10", used: 0, complete: true }, now: NOW });
    assert.equal(preflight.status, "prechecked"); h.mail.vendor!.stopContact.value = true;
    denied(await h.store.reserveSendAttempt(Object.assign({}, request, { prechecked: preflight }), session), "guards");
    assert.equal(h.state.attempts.size, 0);
  });

  it("Session／目前權限由交易內來源提供，前端 canSend／角色／club 不起作用", async () => {
    const h = harness(); h.member.actor.canSend = false;
    denied(await h.store.reserveSendAttempt(Object.assign({}, request, { canSend: true, approved: true }),
      Object.assign({}, session, { canSend: true, role: "pr_lead", clubId: "club-b" })), "guards");
    h.member.active = false;
    denied(await h.store.reserveSendAttempt(request, session), "access_denied");
    assert.equal(h.state.attempts.size, 0);
  });

  for (const field of ["currentVersion", "approvedVersion"] as const) {
    it(`可信 SHA-256 索引不符時拒絕：${field}`, async () => {
      const h = harness(); h.mail[field]!.sha256 = "0".repeat(64);
      denied(await h.store.reserveSendAttempt(request, session), "digest_mismatch");
      assert.equal(h.state.attempts.size, 0);
    });
  }

  it("交易內再次檢查附件及連結證據，不使用前端通過旗標", async () => {
    const h = harness(); h.mail.preSend.evidence = null;
    denied(await h.store.reserveSendAttempt(request, session), "pre_send");
    assert.equal(h.state.attempts.size, 0);
  });

  it("同社團台灣當日已有 30 封時拒絕新增；其他社團額度不影響", async () => {
    const h = harness(); h.state.otherQuota.set(fakeQuotaKey("club-a", "2026-12-10"), 30);
    denied(await h.store.reserveSendAttempt(request, session), "quota_full");
    assert.equal(h.state.attempts.size, 0);
    assert.ok((await h.store.reserveSendAttempt({ ...request, draftId: "draft-b" }, foreignSession)).ok);
  });

  for (const pending of ["sending", "unknown"] as const) {
    it(`29 封加一筆 ${pending} 占滿額度，不新增另一封`, async () => {
      const h = harness(); addSecondDraft(h);
      h.state.otherQuota.set(fakeQuotaKey("club-a", "2026-12-10"), 29);
      const { dispatch } = await dispatched(h);
      if (pending === "unknown") value(await h.store.markSendUnknown(dispatch.execution, "timeout"));
      denied(await h.store.reserveSendAttempt({ ...request, requestId: "request-2", draftId: "draft-second" }, session), "quota_full");
      assert.equal(h.state.attempts.size, 1);
    });
  }

  it("未知／不完整額度不視為零", async () => {
    const h = harness(); h.state.quotaComplete = false;
    denied(await h.store.reserveSendAttempt(request, session), "quota_unconfirmed");
  });

  it("交易快照來源、計數或日期不明時 fail closed，原始例外不外洩", () => {
    const h = harness();
    const snapshot: AttemptTransactionSnapshot = { source: "locked_transaction", actor: h.member.actor, mail: h.mail,
      quota: { source: "mail_send_attempt", clubId: "club-a", date: "2026-12-10", used: 0, complete: true }, requestSeen: false,
      draftInFlight: false, draftAlreadySent: false, now: NOW };
    denied(checkAttemptReservation(request, { ...snapshot, source: "untrusted" } as unknown as AttemptTransactionSnapshot), "unavailable");
    for (const used of [-1, NaN, 0.5]) {
      denied(checkAttemptReservation(request, { ...snapshot, quota: { ...snapshot.quota!, used } }), "quota_unconfirmed");
    }
    denied(checkAttemptReservation(request, { ...snapshot, quota: { ...snapshot.quota!, date: "2026-12-09" } }), "quota_unconfirmed");
    Object.defineProperty(h.mail, "preSend", { get() { throw new Error("fixture private body"); } });
    assert.deepEqual(checkAttemptReservation(request, snapshot), { ok: false, code: "unavailable" });
  });

  it("額度日期用 Asia/Taipei，UTC 前一天的時刻仍核對台灣當日額度", async () => {
    const h = harness(); h.state.at = "2026-12-09T16:00:00Z";
    h.state.otherQuota.set(fakeQuotaKey("club-a", "2026-12-10"), 30);
    denied(await h.store.reserveSendAttempt(request, session), "quota_full");
  });

  it("連續請求及同封不同 requestId 均不得重複登記", async () => {
    const h = harness(); await reserved(h);
    denied(await h.store.reserveSendAttempt(request, session), "duplicate_request");
    denied(await h.store.reserveSendAttempt({ ...request, requestId: "request-2" }, session), "attempt_pending");
    assert.equal(h.state.attempts.size, 1);
  });

  it("兩個並發請求最多一個取得同封作業", async () => {
    const h = harness();
    const results = await Promise.all([h.store.reserveSendAttempt(request, session),
      h.store.reserveSendAttempt({ ...request, requestId: "request-2" }, session)]);
    assert.equal(results.filter(r => r.ok).length, 1); assert.equal(h.state.attempts.size, 1);
  });

  it("剩最後一個額度時，不同草稿的兩個並發請求也只能成功一個", async () => {
    const h = harness(); addSecondDraft(h); h.state.otherQuota.set(fakeQuotaKey("club-a", "2026-12-10"), 29);
    const results = await Promise.all([h.store.reserveSendAttempt(request, session),
      h.store.reserveSendAttempt({ ...request, requestId: "request-2", draftId: "draft-second" }, session)]);
    assert.equal(results.filter(r => r.ok).length, 1); assert.equal(h.state.attempts.size, 1);
  });

  it("已登記作業只可領取一次，封包凍結且 SHA／社團／版本一致", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h);
    assert.equal(attempt.status, "sending");
    assert.equal(attempt.binding.sha256, h.mail.currentVersion.sha256);
    assert.deepEqual(dispatch.message, h.mail.review!.snapshot);
    assert.ok(Object.isFrozen(dispatch.message) && Object.isFrozen(dispatch.message.attachments));
    denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "dispatch_claimed");
    assert.equal("message" in attempt, false); assert.equal("executionId" in attempt, false);
  });

  it("並發領取同一作業最多成功一次", async () => {
    const h = harness(); const attempt = await reserved(h);
    const results = await Promise.all([h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session),
      h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session)]);
    assert.equal(results.filter(r => r.ok).length, 1);
  });

  it("登記後停止聯絡或撤權，不會繼續領取封包", async () => {
    for (const revoke of [false, true]) {
      const h = harness(); const attempt = await reserved(h);
      if (revoke) h.member.actor.canSend = false; else h.mail.vendor!.stopContact.value = true;
      denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "guards");
    }
  });

  it("Gmail 明確成功記錄 sent，重複結果或再次 reserve 不觸發第二次寄送", async () => {
    const h = harness(); const { dispatch } = await dispatched(h);
    const sent = value(await h.store.markSendSent(dispatch.execution, { kind: "gmail_sent", gmailMessageId: "fixture-gmail-id" }));
    assert.equal(sent.status, "sent"); assert.equal(sent.gmailMessageId, "fixture-gmail-id");
    assert.equal(value(await h.store.markSendSent(dispatch.execution, { kind: "gmail_sent", gmailMessageId: "fixture-gmail-id" })).gmailMessageId, "fixture-gmail-id");
    denied(await h.store.reserveSendAttempt({ ...request, requestId: "request-2" }, session), "already_sent");
    const resultText = JSON.stringify(sent);
    assert.equal(resultText.includes(h.mail.draft.to[0]), false); assert.equal(resultText.includes(h.mail.draft.body), false);
  });

  it("可信後端核實並綁定同次 execution 的拒絕證據才能記錄 failed；沒有自動重試", async () => {
    const h = harness(); const { dispatch } = await dispatched(h);
    h.state.verifiedRejections.set("verified-rejection-1", { ...dispatch.execution, httpStatus: 403, conclusion: "confirmed_not_sent" });
    assert.equal(value(await h.store.markSendFailed(dispatch.execution,
      { kind: "gmail_rejected", httpStatus: 403, rejectionEvidenceId: "verified-rejection-1" })).status, "failed");
    assert.equal(h.state.attempts.size, 1);
    denied(await h.store.reserveSendAttempt(request, session), "duplicate_request");
    value(await h.store.reserveSendAttempt({ ...request, requestId: "manual-request-2" }, session));
    assert.equal(h.state.attempts.size, 2);
  });

  it("5xx 不能記錄為確定失敗，必須維持未決或轉 unknown", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h);
    h.state.verifiedRejections.set("untrusted-classification", { ...dispatch.execution, httpStatus: 503, conclusion: "confirmed_not_sent" });
    denied(await h.store.markSendFailed(dispatch.execution,
      { kind: "gmail_rejected", httpStatus: 503, rejectionEvidenceId: "untrusted-classification" }), "evidence_invalid");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "unknown");
    denied(await h.store.reserveSendAttempt({ ...request, requestId: "request-2" }, session), "attempt_pending");
  });

  for (const cause of ["timeout", "network_error", "server_error", "interrupted"] as const) {
    it(`未知結果不自動改 failed 或重送：${cause}`, async () => {
      const h = harness(); const { attempt, dispatch } = await dispatched(h);
      assert.equal(value(await h.store.markSendUnknown(dispatch.execution, cause)).status, "unknown");
      h.state.at = "2026-12-11T14:00:00+08:00";
      denied(await h.store.reserveSendAttempt({ ...request, requestId: "request-2" }, session), "attempt_pending");
      denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "state_conflict");
      assert.equal(h.state.attempts.size, 1);
    });
  }

  it("人工核對拒絕組員自報公關長、失效 Session 及不同社團公關長", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h);
    value(await h.store.markSendUnknown(dispatch.execution, "timeout"));
    const resolve = { attemptId: attempt.id, conclusion: "confirmed_not_sent" as const };
    denied(await h.store.resolveUnknownAttempt(resolve, Object.assign({}, session, { role: "pr_lead" })), "access_denied");
    denied(await h.store.resolveUnknownAttempt(resolve, foreignSession), "not_found");
    h.lead.active = false; denied(await h.store.resolveUnknownAttempt(resolve, leadSession), "access_denied");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "unknown");
  });

  for (const conclusion of ["confirmed_sent", "confirmed_not_sent"] as const) {
    it(`人工核對保存可信處理者、時間、結論（未寄出映射僅候選 fixture）：${conclusion}`, async () => {
      const h = harness(); const { attempt, dispatch } = await dispatched(h);
      value(await h.store.markSendUnknown(dispatch.execution, "timeout")); h.state.at = "2026-12-10T14:10:00+08:00";
      const resolved = value(await h.store.resolveUnknownAttempt({ attemptId: attempt.id, conclusion }, leadSession));
      assert.equal(resolved.status, conclusion === "confirmed_sent" ? "sent" : "failed");
      assert.deepEqual(resolved.resolution, { by: "fixture-lead-a", at: h.state.at, conclusion });
      denied(await h.store.resolveUnknownAttempt({ attemptId: attempt.id, conclusion }, leadSession), "state_conflict");
      denied(await h.store.markSendSent(dispatch.execution, { kind: "gmail_sent", gmailMessageId: "late-response" }), "resolution_conflict");
      assert.equal(h.state.attempts.size, 1);
      if (conclusion === "confirmed_not_sent") value(await h.store.reserveSendAttempt({ ...request, requestId: "manual-request-2" }, session));
    });
  }

  it("sending 嚴格超過五分鐘只轉 unknown，不釋放或重送", async () => {
    const h = harness(); const attempt = await reserved(h);
    h.state.at = "2026-12-10T14:05:00+08:00";
    denied(await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, leadSession), "not_stale");
    h.state.at = "2026-12-10T14:05:01+08:00";
    assert.equal(value(await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, leadSession)).status, "unknown");
    denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "state_conflict");
    assert.equal(h.state.attempts.size, 1);
  });

  it("沒有先跑恢復也不能延遲領取超時作業", async () => {
    const h = harness(); const attempt = await reserved(h); h.state.at = "2026-12-10T14:05:01+08:00";
    denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "state_conflict");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "unknown");
  });

  it("已開始的原次 Dispatch 超時恢復後可保存遲到成功，仍不能重取封包", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h); h.state.at = "2026-12-10T14:05:01+08:00";
    value(await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, leadSession));
    assert.equal(value(await h.store.markSendSent(dispatch.execution, { kind: "gmail_sent", gmailMessageId: "late-result" })).status, "sent");
    denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "state_conflict");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "sent");
  });

  it("跨社團不能讀取、領取、恢復或回報其他社團作業", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h);
    denied(await h.store.readSendAttempt({ attemptId: attempt.id }, foreignSession), "not_found");
    denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, foreignSession), "not_found");
    denied(await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, foreignSession), "not_found");
    denied(await h.store.reserveSendAttempt(request, foreignSession), "not_found");
    denied(await h.store.markSendSent({ ...dispatch.execution, clubId: "club-b" } as SendAttemptExecution,
      { kind: "gmail_sent", gmailMessageId: "forged" }), "state_conflict");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "sending");
  });

  for (const pending of ["sending", "unknown"] as const) {
    it(`同封已有 ${pending}，改 revision 並重新逐封核准仍不能登記第二筆`, async () => {
      const h = harness(); const { dispatch } = await dispatched(h);
      if (pending === "unknown") value(await h.store.markSendUnknown(dispatch.execution, "timeout"));
      const revised = currentMail("draft-a", "club-a", "draft-v2");
      h.state.mails.set(fakeMailKey("club-a", "draft-a"), revised);
      denied(await h.store.reserveSendAttempt({ ...request, requestId: "revision-2", expectedRevision: "draft-v2" }, session), "attempt_pending");
      assert.equal(h.state.attempts.size, 1);
    });
  }

  for (const httpStatus of [400, 401, 403, 408, 429]) {
    it(`只有 HTTP ${httpStatus} 或自報 verified 不能標成 failed，須轉 unknown 並阻擋重送`, async () => {
      const h = harness(); const { attempt, dispatch } = await dispatched(h);
      const claimed = { kind: "gmail_rejected" as const, httpStatus, rejectionEvidenceId: "caller-asserted",
        verified: true, source: "trusted_gmail_adapter" };
      denied(await h.store.markSendFailed(dispatch.execution, claimed), "evidence_invalid");
      assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "unknown");
      denied(await h.store.reserveSendAttempt({ ...request, requestId: "request-2" }, session), "attempt_pending");
      denied(await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session), "state_conflict");
      assert.equal(h.state.attempts.size, 1);
    });
  }

  it("舊介面只有 4xx、沒有可信證據參照時也不能解除未決", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h);
    // @ts-expect-error HTTP 4xx 本身不足以構成未寄出證據；執行期仍須 fail closed。
    denied(await h.store.markSendFailed(dispatch.execution, { kind: "gmail_rejected", httpStatus: 403 }), "evidence_invalid");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "unknown");
  });

  for (const field of ["attemptId", "clubId", "executionId", "version", "httpStatus"] as const) {
    it(`可信拒絕證據綁定 ${field} 不符時不能套用到目前作業`, async () => {
      const h = harness(); const { attempt, dispatch } = await dispatched(h);
      const proof = { ...dispatch.execution, httpStatus: 403, conclusion: "confirmed_not_sent" as const };
      const mismatched = field === "version" ? { ...proof, version: proof.version + 1 } :
        field === "httpStatus" ? { ...proof, httpStatus: 400 } : { ...proof, [field]: "foreign-value" };
      h.state.verifiedRejections.set("other-rejection", mismatched);
      denied(await h.store.markSendFailed(dispatch.execution,
        { kind: "gmail_rejected", httpStatus: 403, rejectionEvidenceId: "other-rejection" }), "evidence_invalid");
      assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "unknown");
    });
  }

  it("同一 execution 的錯誤 version 不能回報成功或改寫狀態", async () => {
    const h = harness(); const { attempt, dispatch } = await dispatched(h);
    denied(await h.store.markSendSent({ ...dispatch.execution, version: dispatch.execution.version + 1 },
      { kind: "gmail_sent", gmailMessageId: "wrong-version" }), "state_conflict");
    assert.equal(value(await h.store.readSendAttempt({ attemptId: attempt.id }, session)).status, "sending");
    assert.equal(value(await h.store.markSendSent(dispatch.execution,
      { kind: "gmail_sent", gmailMessageId: "correct-version" })).status, "sent");
  });

  it("任意作業 ID 或假 execution 不能回報 Gmail 成功", async () => {
    const h = harness(); const { dispatch } = await dispatched(h);
    denied(await h.store.markSendSent({ ...dispatch.execution, executionId: "forged" } as SendAttemptExecution,
      { kind: "gmail_sent", gmailMessageId: "forged" }), "state_conflict");
  });
});

/** 只供 tsc 的負向契約檢查，不執行、不匯出寄信能力到正式服務。 */
export function compileOnlyDispatchContract(adapter: RegisteredGmailAdapter, draft: ReviewDraft,
  preflight: MailSendPreflightResult, attempt: MailSendAttempt, dispatch: RegisteredMailDispatch) {
  // @ts-expect-error 裸草稿不是已登記作業的識別請求。
  void adapter.sendRegisteredAttempt(draft, session);
  // @ts-expect-error prechecked 不是寄送作業／封包。
  void adapter.sendRegisteredAttempt(preflight, session);
  // @ts-expect-error 作業 DTO 也不是識別請求。
  void adapter.sendRegisteredAttempt(attempt, session);
  // @ts-expect-error 已領取封包也不得由呼叫端重放給 Gmail；每次都須查 Store。
  void adapter.sendRegisteredAttempt(dispatch, session);
}
