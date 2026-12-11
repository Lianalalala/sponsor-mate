// 完全離線。Map／Promise 不能證明 Neon 跨程序交易；所有識別、內容與憑證均為 fixture。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { approveReview, submitForReview } from "../../../mail-review/index.ts";
import { serializeDraftVersion } from "../../../mail-storage/version-envelope.ts";
import { createRegisteredGmailAdapter, type MailDeliveryStore } from "../../gmail-adapter.ts";
import type { CurrentAttemptActor, CurrentAttemptMail, SendAttemptExecution } from "../../attempts.ts";
import { MAIL_COLUMNS } from "../../../sheets/schema.ts";
import { RECORD_COLUMNS } from "../../../washing/write-plan.ts";
import { createMailWritebackWorker, type MailWritebackTransport } from "../../../sheets/mail-writeback.ts";
import type { MailWritebackExecution, MailWritebackOutcome, MailWritebackStore, SentMailSnapshot } from "../../../sheets/mail-writeback-contract.ts";
import { writebackPersistenceState } from "../../../sheets/mail-writeback-contract.ts";
import type { SheetsConnection } from "../../../sheets/transport.ts";
import { createFakeAttemptAdapter, fakeMailKey, type FakeAttemptState } from "./fake-attempt-adapter.ts";
import { mailFixture, type Mutable } from "./mail-fixture.ts";

export const DELIVERY_NOW = "2026-12-11T12:00:00+08:00";
export const deliverySession = { sessionId: "fixture-session-a" };
export const deliveryForeignSession = { sessionId: "fixture-session-b" };
export const deliveryRequest = { requestId: "fixture-request-a", draftId: "draft-a", expectedRevision: "draft-v1" };
export const fixtureBytes = Buffer.from("%PDF-fixture-only\n中文附件\n", "utf8");
export const fixtureHash = createHash("sha256").update(fixtureBytes).digest("hex");

function makeMail(clubId: string, draftId: string): Mutable<CurrentAttemptMail> {
  const mail = mailFixture(); mail.draft.clubId = clubId; mail.draft.id = draftId; mail.vendor!.clubId = clubId;
  for (const file of mail.draft.attachments) file.metadata = { fileName: "虛構企劃書.pdf", contentType: "application/pdf",
    byteLength: fixtureBytes.byteLength, sha256: fixtureHash };
  for (const proof of mail.preSend.evidence!.links) proof.draftId = draftId;
  const actor = { id: `fixture-reviewer-${clubId}`, clubId, canSubmitForReview: true, canApprove: true };
  const submitted = submitForReview(mail.draft, actor, "2026-12-11T11:00:00+08:00"); assert.ok(submitted.ok);
  const reviewed = approveReview(submitted.review, mail.draft, actor, "2026-12-11T11:01:00+08:00"); assert.ok(reviewed.ok);
  const encoded = serializeDraftVersion(mail.draft); assert.ok(encoded.ok);
  const version = { clubId, draftId, draftRevision: mail.draft.revision, sha256: encoded.value.sha256 };
  return structuredClone({ draft: mail.draft, review: reviewed.review, currentVersion: version,
    approvedVersion: version, vendor: mail.vendor, preSend: mail.preSend }) as Mutable<CurrentAttemptMail>;
}
interface Job {
  snapshot: SentMailSnapshot;
  sheet: { clubId: string; spreadsheetId: string };
  version: number;
  started: boolean;
  digest: string | null;
  claim: MailWritebackExecution | null;
  outcome: MailWritebackOutcome;
  persistedState: "pending" | "complete" | "needs_review";
}

export function deliveryHarness() {
  const mail = makeMail("club-a", "draft-a");
  const foreignMail = makeMail("club-b", "draft-b");
  const actor = (clubId: string): CurrentAttemptActor => ({ id: `fixture-sender-${clubId}`, clubId,
    role: "pr_lead", canSend: true, canReadAttempts: true });
  const state: FakeAttemptState = { at: DELIVERY_NOW, quotaComplete: true, attempts: new Map(), otherQuota: new Map(),
    verifiedRejections: new Map(), sessions: new Map([
      [deliverySession.sessionId, { active: true, actor: actor("club-a") }],
      [deliveryForeignSession.sessionId, { active: true, actor: actor("club-b") }],
    ]), mails: new Map([[fakeMailKey("club-a", "draft-a"), mail], [fakeMailKey("club-b", "draft-b"), foreignMail]]) };
  const jobs = new Map<string, Job>();
  const controls = { failBeforeSent: false, failDuringOutbox: false, failAfterSent: false, failFinish: false, failAfterBegin: false, denyBegin: false };
  const attemptStore = createFakeAttemptAdapter(state, {
    onSent(candidate, execution, evidence, dispatch) {
        assert.equal(state.inTransaction, true);
        const result = { value: candidate };
        const immutableDraft = state.attempts.get(execution.attemptId)!.message;
        const original = state.mails.get(fakeMailKey(execution.clubId, immutableDraft.id))!;
        assert.ok(original.review?.status === "approved");
        // 與 sent 同一同步 Fake transaction；任何準備失敗都在 Map／attempt mutation 前。
        const snapshot: SentMailSnapshot = structuredClone({ source: "persisted_sent", attempt: result.value, execution, dispatch,
          evidence, sentAt: state.at, mailId: `fixture-mail-${result.value.id}`, draft: immutableDraft, review: original.review,
          relation: { clubId: execution.clubId, recordId: "fixture-record-a", vendorId: immutableDraft.vendor.id!, eventId: immutableDraft.event.id! },
          contentVersion: { ...original.currentVersion, reference: "fixture-controlled-version-ref" },
          attachmentVersions: immutableDraft.attachments.map(f => ({ clubId: execution.clubId, draftId: immutableDraft.id,
            draftRevision: immutableDraft.revision, fileRef: f.fileRef!, version: f.version!, ...f.metadata! })),
          kind: "首次邀約", summary: "虛構合作邀約摘要", createdBy: "fixture-author", createdAt: "2026-12-11T10:00:00+08:00",
          updatedBy: result.value.binding.actorId, updatedAt: state.at });
        if (controls.failDuringOutbox) throw new Error("fixture outbox preparation failure");
        assert.equal(jobs.has(result.value.id), false);
        jobs.set(result.value.id, { snapshot, sheet: { clubId: execution.clubId, spreadsheetId: `fixture-sheet-${execution.clubId}` },
          version: 0, started: false, digest: null, claim: null, outcome: { status: "pending" }, persistedState: "pending" });
    },
  });
  const store: MailDeliveryStore = { ...attemptStore,
    async markSendSent(execution, evidence) {
      if (controls.failBeforeSent) throw new Error("fixture private save failure");
      const result = await attemptStore.markSendSent(execution, evidence);
      if (controls.failAfterSent) throw new Error("fixture private commit response failure");
      return result;
    },
  };
  let sequence = 0;
  function current(execution: MailWritebackExecution) {
    const job = jobs.get(execution.attemptId);
    return job && job.claim && JSON.stringify(job.claim) === JSON.stringify(execution) ? job : null;
  }
  const writebackStore: MailWritebackStore = {
    async claim(request, session) {
      const member = state.sessions.get(session.sessionId);
      if (!member?.active || !member.actor.canReadAttempts) return { status: "blocked", code: "access_denied" };
      const job = jobs.get(request.attemptId);
      if (!job || job.snapshot.attempt.binding.clubId !== member.actor.clubId) return { status: "blocked", code: "access_denied" };
      if (job.outcome.status === "complete") return { status: "complete" };
      if (job.outcome.status === "conflict") return { status: "blocked", code: "row_conflict" };
      if (job.claim) return { status: "blocked", code: "busy" };
      const execution = { jobId: `fixture-job-${request.attemptId}`, attemptId: request.attemptId, clubId: member.actor.clubId,
        mailId: job.snapshot.mailId, spreadsheetId: job.sheet.spreadsheetId, claimId: `fixture-claim-${++sequence}`, version: ++job.version };
      job.claim = execution;
      return { status: "claimed", value: structuredClone({ execution, action: job.started ? "reconcile_only" : "append_once",
        snapshot: job.snapshot, sheet: job.sheet }) };
    },
    async beginAppend(execution, rowSha256) {
      const job = current(execution);
      if (!job || job.started || controls.denyBegin) return false;
      job.started = true; job.digest = rowSha256;
      if (controls.failAfterBegin) throw new Error("fixture private begin commit response failure");
      return true;
    },
    async finish(execution, outcome) {
      const job = current(execution);
      if (!job || (job.started && outcome.status === "pending")) return false;
      if (controls.failFinish) throw new Error("fixture private finish failure");
      job.outcome = structuredClone(outcome); job.persistedState = writebackPersistenceState(outcome); job.claim = null;
      return true;
    },
  };
  const tokenCalls: string[] = [];
  const tokenProvider = { async getAccessToken(clubId: string) { tokenCalls.push(clubId); return `fixture-token-${clubId}`; } };
  const getAccessToken = (clubId: string) => tokenProvider.getAccessToken(clubId);
  const sheetBindings = new Map<string, string | null>([["club-a", "fixture-sheet-club-a"], ["club-b", "fixture-sheet-club-b"]]);
  const getSpreadsheetId = async (clubId: string) => sheetBindings.get(clubId) ?? null;
  const gmailRequests: { url: string; init?: RequestInit }[] = [];
  const gmail = { respond: async (): Promise<Response> => Response.json({ id: "fixture-api-message-id" }) };
  const fetcher: typeof fetch = async (url, init) => {
    assert.notEqual(state.inTransaction, true, "Gmail 不可在 Fake DB transaction 中呼叫");
    gmailRequests.push({ url: String(url), init }); return gmail.respond();
  };
  const attachments = { async loadVersion(request: import("../../mime.ts").AttachmentVersionRequest) {
    return { ...request, fileName: "虛構企劃書.pdf", contentType: "application/pdf", sha256: fixtureHash, bytes: fixtureBytes };
  } };
  const senderSource = { async loadSender(clubId: string) { return { clubId, email: `sender-${clubId}@example.invalid` }; } };
  const deps = { store, getAccessToken, senderSource, attachments, fetcher };
  const adapter = createRegisteredGmailAdapter(deps);
  const table: import("../../../sheets/transport.ts").SheetCell[][] = [[...MAIL_COLUMNS], MAIL_COLUMNS.map(() => "fixture note")];
  const recordsTable: import("../../../sheets/transport.ts").SheetCell[][] = [[...RECORD_COLUMNS], RECORD_COLUMNS.map(() => "fixture note"),
    RECORD_COLUMNS.map(c => c === "往來ID" ? "fixture-record-a" : c === "廠商ID" ? "vendor-a" : c === "活動ID" ? "event-a" : "")];
  const sheets = { reads: 0, appends: 0, mode: "ok" as "ok" | "timeout_before" | "timeout_after" | "5xx_after" | "incomplete" | "bad_range",
    failRead: false, connections: [] as string[] };
  const makeTransport = (connection: SheetsConnection): MailWritebackTransport => {
    sheets.connections.push(connection.spreadsheetId);
    return {
      async readValues(range) {
        sheets.reads++; await connection.getAccessToken();
        if (sheets.failRead) throw new Error("fixture private read failure");
        return structuredClone(range === "'3. 往來紀錄'" ? recordsTable : table);
      },
      async appendRows(range, rows) {
        sheets.appends++; await connection.getAccessToken();
        assert.equal(range, "'4. 信件紀錄'!A3:Y");
        if (sheets.mode === "timeout_before") throw new Error("fixture private timeout before");
        table.push(...rows.map(r => [...r]));
        if (["timeout_after", "5xx_after"].includes(sheets.mode)) throw new Error("fixture private ambiguous write");
        return { updatedRange: sheets.mode === "bad_range" ? "'4. 信件紀錄'!A1:Y1" : `'4. 信件紀錄'!A${table.length}:Y${table.length}`,
          updatedRows: sheets.mode === "incomplete" ? 0 : rows.length };
      },
    };
  };
  const worker = createMailWritebackWorker({ store: writebackStore, getAccessToken, getSpreadsheetId, makeTransport });
  const expireClaim = (attemptId: string) => { const job = jobs.get(attemptId)!; job.claim = null; job.version++; };
  async function reserve() { const result = await store.reserveSendAttempt(deliveryRequest, deliverySession); assert.ok(result.ok); return result.value; }
  async function send() {
    const attempt = await reserve();
    const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    return { attempt, result };
  }
  return { state, mail, jobs, controls, store, attemptStore, writebackStore, tokenCalls, tokenProvider, gmailRequests, gmail,
    deps, adapter, attachments, table, recordsTable, sheets, makeTransport, worker, expireClaim, reserve, send, sheetBindings, getSpreadsheetId };
}

export type DeliveryHarness = ReturnType<typeof deliveryHarness>;
export function executionFor(h: DeliveryHarness, id: string): SendAttemptExecution { return h.jobs.get(id)!.snapshot.execution; }
