// 測試專用：單一 process 的 Map／Promise 序列，沒有 Neon、SQL、HTTP 或 Gmail。
import { serializeDraftVersion, verifyDraftVersion } from "../../../mail-storage/version-envelope.ts";
import { parseInstant, toTaipeiDate } from "../../../rules/time.ts";
import { checkAttemptReservation, checkStaleSendingRecovery } from "../../attempt-checks.ts";
import { checkGmailSentTransition, verifyPreDispatchNotSentEvidence } from "../../result-checks.ts";
import type {
  AttemptTransactionSnapshot, CurrentAttemptActor, CurrentAttemptMail, GmailNotSentEvidence,
  GmailSentEvidence, MailSendAttempt, MailSendAttemptStore, PersistedSendDispatch, RegisteredMailDispatch,
  ReserveSendAttemptRequest, SendAttemptErrorCode, SendAttemptExecution, SendAttemptResult,
  SendAttemptSession, SendUnknownCause,
} from "../../attempts.ts";

interface StoredAttempt {
  record: MailSendAttempt;
  message: RegisteredMailDispatch["message"];
  executionId: string | null;
  dispatch: PersistedSendDispatch | null;
}
export interface FakeAttemptState {
  at: string;
  sessions: Map<string, { active: boolean; actor: CurrentAttemptActor }>;
  mails: Map<string, CurrentAttemptMail>;
  /** fixture 中其他既有寄件的權威占用數；不和 attempts 重複。不是正式計數 SQL。 */
  otherQuota: Map<string, number>;
  quotaComplete: boolean;
  /** 獨立的可信驗證 fixture；只由測試後端提供，不從 markSendFailed 參數填入。 */
  verifiedRejections: Map<string, {
    attemptId: string; clubId: string; executionId: string; version: number;
    httpStatus: number; conclusion: "confirmed_not_sent";
  }>;
  attempts: Map<string, StoredAttempt>;
  inTransaction?: boolean;
  conflicts?: { attemptId: string; executionId: string; gmailMessageId: string; code: string }[];
}
export const fakeMailKey = (clubId: string, draftId: string) => JSON.stringify([clubId, draftId]);
export const fakeQuotaKey = (clubId: string, date: string) => JSON.stringify([clubId, date]);
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const fail = (code: SendAttemptErrorCode): SendAttemptResult<never> => Object.freeze({ ok: false, code });
const ok = <T>(value: T): SendAttemptResult<T> => ({ ok: true, value });
function frozen<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(frozen); Object.freeze(value);
  }
  return value;
}

export function createFakeAttemptAdapter(state: FakeAttemptState, hooks: {
  /** 同一同步 Fake transaction；準備失敗必須在任何 mutation 前拋錯。不是 PostgreSQL rollback 證明。 */
  onSent?(attempt: MailSendAttempt, execution: SendAttemptExecution, evidence: GmailSentEvidence, dispatch: PersistedSendDispatch): void;
} = {}): MailSendAttemptStore {
  // 故意使用粗粒度序列模擬一筆交易。它不能證明 PostgreSQL 鎖、rollback 或跨程序持久化。
  let tail: Promise<unknown> = Promise.resolve();
  function atomic<T>(run: () => SendAttemptResult<T>): Promise<SendAttemptResult<T>> {
    const next = tail.then(() => {
      state.inTransaction = true;
      try { return run(); } finally { state.inTransaction = false; }
    }).catch(() => fail("unavailable"));
    tail = next; return next;
  }
  function actorFor(session: SendAttemptSession) {
    const sessionState = text(session?.sessionId) ? state.sessions.get(session.sessionId) : null;
    const actor = sessionState?.actor;
    return sessionState?.active === true && actor && text(actor.id) && text(actor.clubId) &&
      ["pr_lead", "member"].includes(actor.role) ? actor : null;
  }
  function used(clubId: string) {
    const date = toTaipeiDate(state.at)!;
    let count = state.otherQuota.get(fakeQuotaKey(clubId, date)) ?? 0;
    for (const { record: a } of state.attempts.values()) {
      if (a.binding.clubId !== clubId) continue;
      // fixture 保守計入跨日未決；正式日期歸屬與歷史去重由 Liana 的權威 Store 查詢處理。
      if (a.status === "sending" || a.status === "unknown" || (a.status === "sent" && a.quotaDate === date)) count++;
    }
    return count;
  }
  function snapshot(actor: CurrentAttemptActor, request: ReserveSendAttemptRequest): AttemptTransactionSnapshot {
    const attempts = [...state.attempts.values()].map(a => a.record).filter(a => a.binding.clubId === actor.clubId);
    return {
      source: "locked_transaction", actor, mail: state.mails.get(fakeMailKey(actor.clubId, request.draftId)) ?? null,
      now: state.at, quota: { source: "mail_send_attempt", clubId: actor.clubId,
        date: toTaipeiDate(state.at)!, used: used(actor.clubId), complete: state.quotaComplete },
      requestSeen: attempts.some(a => a.requestId === request.requestId),
      draftInFlight: attempts.some(a => a.binding.draftId === request.draftId && ["sending", "unknown"].includes(a.status)),
      draftAlreadySent: attempts.some(a => a.binding.draftId === request.draftId && a.status === "sent"),
    };
  }
  function scoped(attemptId: string, actor: CurrentAttemptActor) {
    const item = state.attempts.get(attemptId);
    return item?.record.binding.clubId === actor.clubId ? item : null;
  }
  function view(item: StoredAttempt) { return frozen(structuredClone(item.record)); }
  function change(item: StoredAttempt, values: Partial<MailSendAttempt>) {
    item.record = { ...item.record, ...values, updatedAt: state.at, version: item.record.version + 1 };
    if (item.dispatch && item.record.resolution === null) item.dispatch = { ...item.dispatch, resultVersion: item.record.version };
    return ok(view(item));
  }
  function executionItem(execution: SendAttemptExecution) {
    const item = state.attempts.get(execution?.attemptId);
    if (!item || item.record.binding.clubId !== execution.clubId) return null;
    return item.executionId !== null && item.executionId === execution.executionId &&
      item.record.version === execution.version && item.record.status === "sending" ? item : null;
  }
  function finish(execution: SendAttemptExecution, run: (item: StoredAttempt) => SendAttemptResult<MailSendAttempt>) {
    return atomic(() => {
      if (parseInstant(state.at) === null) return fail("unavailable");
      const item = executionItem(execution);
      return item ? run(item) : fail("state_conflict");
    });
  }

  return {
    reserveSendAttempt(request, session) {
      return atomic(() => {
        const actor = actorFor(session); if (!actor) return fail("access_denied");
        const checked = checkAttemptReservation(request, snapshot(actor, request));
        if (!checked.ok) return checked;
        const current = state.mails.get(fakeMailKey(actor.clubId, request.draftId))!;
        const encoded = serializeDraftVersion(current.draft); if (!encoded.ok) return fail("digest_mismatch");
        const verified = verifyDraftVersion(encoded.value.bytes, current.currentVersion);
        if (!verified.ok) return fail("digest_mismatch");
        const id = `fixture-attempt-${state.attempts.size + 1}`;
        const item: StoredAttempt = { message: verified.value.envelope.draft, executionId: null, dispatch: null, record: {
          id, binding: checked.value.binding, requestId: request.requestId, status: "sending",
          createdAt: state.at, updatedAt: state.at, quotaDate: checked.value.quotaDate, version: 0,
          messageIdHeader: `<${id}@sponsor.example.invalid>`, gmailMessageId: null, resolution: null,
        } };
        state.attempts.set(id, item); return ok(view(item));
      });
    },
    readSendAttempt(request, session) {
      return atomic(() => {
        const actor = actorFor(session); if (!actor || actor.canReadAttempts !== true) return fail("access_denied");
        const item = scoped(request?.attemptId, actor); return item ? ok(view(item)) : fail("not_found");
      });
    },
    takeSendAttemptForDispatch(request, session) {
      return atomic(() => {
        const actor = actorFor(session); if (!actor) return fail("access_denied");
        const item = scoped(request?.attemptId, actor); if (!item) return fail("not_found");
        if (item.record.status !== "sending") return fail("state_conflict");
        const age = checkStaleSendingRecovery(item.record, state.at);
        if (age.ok) { change(item, { status: "unknown" }); return fail("state_conflict"); }
        if (age.code !== "not_stale") return age;
        if (item.executionId !== null) return fail("dispatch_claimed");
        const reserveRequest = { requestId: item.record.requestId, draftId: item.record.binding.draftId,
          expectedRevision: item.record.binding.draftRevision };
        const current = snapshot(actor, reserveRequest);
        const checked = checkAttemptReservation(reserveRequest, { ...current, requestSeen: false,
          draftInFlight: false, quota: current.quota && { ...current.quota, used: current.quota.used - 1 } });
        if (!checked.ok) return checked;
        if (JSON.stringify(checked.value.binding) !== JSON.stringify(item.record.binding)) return fail("version_conflict");
        item.executionId = `fixture-execution-${item.record.id}`;
        item.record = { ...item.record, updatedAt: state.at, version: item.record.version + 1 };
        const execution = frozen({ attemptId: item.record.id, clubId: actor.clubId,
          executionId: item.executionId, version: item.record.version }) as SendAttemptExecution;
        item.dispatch = { executionId: execution.executionId, executionVersion: execution.version,
          httpStarted: false, resultVersion: item.record.version };
        const version = { clubId: actor.clubId, draftId: item.record.binding.draftId,
          draftRevision: item.record.binding.draftRevision, sha256: item.record.binding.sha256 };
        return ok(Object.freeze({ source: "immutable_mail_draft_revision" as const, version, approvedVersion: version,
          execution, message: item.message, messageIdHeader: item.record.messageIdHeader }));
      });
    },
    beginGmailHttp(execution, session) {
      return atomic(() => {
        const item = executionItem(execution), actor = actorFor(session);
        if (!item || !item.dispatch || item.dispatch.httpStarted) return fail("state_conflict");
        if (!actor || actor.clubId !== execution.clubId || actor.id !== item.record.binding.actorId) return fail("access_denied");
        const stale = checkStaleSendingRecovery(item.record, state.at);
        if (stale.ok) { change(item, { status: "unknown" }); return fail("state_conflict"); }
        if (stale.code !== "not_stale") return stale;
        const request = { requestId: item.record.requestId, draftId: item.record.binding.draftId, expectedRevision: item.record.binding.draftRevision };
        const current = snapshot(actor, request);
        const checked = checkAttemptReservation(request, { ...current, requestSeen: false, draftInFlight: false,
          quota: current.quota && { ...current.quota, used: current.quota.used - 1 } });
        if (!checked.ok) return checked;
        if (JSON.stringify(checked.value.binding) !== JSON.stringify(item.record.binding)) return fail("version_conflict");
        item.dispatch = { ...item.dispatch, httpStarted: true };
        return ok(null);
      });
    },
    markSendPreDispatchFailed(execution, evidence) {
      return finish(execution, item => {
        if (!item.dispatch || item.dispatch.httpStarted || !verifyPreDispatchNotSentEvidence(execution, evidence)) {
          change(item, { status: "unknown" }); return fail("evidence_invalid");
        }
        return change(item, { status: "failed" });
      });
    },
    markSendSent(execution: SendAttemptExecution, evidence: GmailSentEvidence) {
      return atomic(() => {
        if (parseInstant(state.at) === null) return fail("unavailable");
        const item = state.attempts.get(execution?.attemptId);
        if (!item) return fail("state_conflict");
        const checked = checkGmailSentTransition(item.record, item.dispatch, execution, evidence);
        if (!checked.ok) {
          if (checked.code === "resolution_conflict") (state.conflicts ??= []).push({
            attemptId: execution.attemptId, executionId: execution.executionId, gmailMessageId: evidence.gmailMessageId, code: checked.code,
          });
          return checked;
        }
        if (checked.value === "already_sent") return ok(view(item));
        const candidate = { ...item.record, status: "sent" as const, gmailMessageId: evidence.gmailMessageId,
          updatedAt: state.at, version: item.record.version + 1 };
        const dispatch = { ...item.dispatch!, resultVersion: candidate.version };
        hooks.onSent?.(candidate, execution, evidence, dispatch);
        item.record = candidate; item.dispatch = dispatch;
        return ok(view(item));
      });
    },
    markSendFailed(execution: SendAttemptExecution, evidence: GmailNotSentEvidence) {
      return finish(execution, item => {
        const proof = text(evidence?.rejectionEvidenceId) ? state.verifiedRejections.get(evidence.rejectionEvidenceId) : null;
        if (item.dispatch?.httpStarted === true && evidence?.kind === "gmail_rejected" && Number.isInteger(evidence.httpStatus) &&
          evidence.httpStatus >= 400 && evidence.httpStatus < 500 && proof?.conclusion === "confirmed_not_sent" &&
          proof.httpStatus === evidence.httpStatus && proof.attemptId === item.record.id &&
          proof.clubId === item.record.binding.clubId && proof.executionId === execution.executionId &&
          proof.version === execution.version) return change(item, { status: "failed" });
        // 4xx／自報旗標不是確定未寄出的證據；保留額度及防重複，不得自動重送。
        change(item, { status: "unknown" });
        return fail("evidence_invalid");
      });
    },
    markSendUnknown(execution: SendAttemptExecution, cause: SendUnknownCause) {
      return finish(execution, item => ["timeout", "network_error", "server_error", "interrupted"].includes(cause)
        ? change(item, { status: "unknown" }) : fail("evidence_invalid"));
    },
    resolveUnknownAttempt(request, session) {
      return atomic(() => {
        const actor = actorFor(session); if (!actor || actor.role !== "pr_lead") return fail("access_denied");
        if (parseInstant(state.at) === null) return fail("unavailable");
        const item = scoped(request?.attemptId, actor); if (!item) return fail("not_found");
        if (item.record.status !== "unknown") return fail("state_conflict");
        if (!["confirmed_sent", "confirmed_not_sent"].includes(request.conclusion)) return fail("invalid_request");
        // 已確認 D-033 映射；仍只是離線 Fake，不代表 Neon CAS／鎖已完成。
        return change(item, { status: request.conclusion === "confirmed_sent" ? "sent" : "failed",
          resolution: { by: actor.id, at: state.at, conclusion: request.conclusion } });
      });
    },
    recoverStaleSendingAttempt(request, session) {
      return atomic(() => {
        const actor = actorFor(session); if (!actor || actor.role !== "pr_lead") return fail("access_denied");
        const item = scoped(request?.attemptId, actor); if (!item) return fail("not_found");
        const checked = checkStaleSendingRecovery(item.record, state.at);
        if (!checked.ok) return checked;
        return change(item, { status: "unknown" });
      });
    },
  };
}
