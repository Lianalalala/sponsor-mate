// 交易內可重用的純檢查；通過不代表資料庫已保留作業或可呼叫 Gmail。
import { serializeDraftVersion } from "../mail-storage/version-envelope.ts";
import type { ExpectedDraftVersion } from "../mail-storage/types.ts";
import { checkPreSend } from "../pre-send/index.ts";
import { DAILY_SEND_LIMIT } from "../rules/daily-limit.ts";
import { parseInstant, toTaipeiDate } from "../rules/time.ts";
import { evaluateSendGuards } from "./guards.ts";
import type { AttemptTransactionSnapshot, MailSendAttempt, ReserveSendAttemptRequest, SendAttemptBinding, SendAttemptErrorCode, SendAttemptResult } from "./attempts.ts";

const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const failure = (code: SendAttemptErrorCode): SendAttemptResult<never> => Object.freeze({ ok: false, code });
export const SEND_ATTEMPT_STALE_AFTER_MS = 5 * 60_000;

/** 只檢查超時條件，不更新狀態、不釋放作業；正式 Adapter 仍須在鎖內核對並更新。 */
export function checkStaleSendingRecovery(
  attempt: Pick<MailSendAttempt, "status" | "createdAt">, nowValue: string,
): SendAttemptResult<null> {
  try {
    const now = parseInstant(nowValue), created = parseInstant(attempt.createdAt);
    if (now === null || created === null || now < created) return failure("unavailable");
    if (attempt.status !== "sending") return failure("state_conflict");
    if (now - created <= SEND_ATTEMPT_STALE_AFTER_MS) return failure("not_stale");
    return Object.freeze({ ok: true, value: null });
  } catch { return failure("unavailable"); }
}

export function checkAttemptReservation(
  request: ReserveSendAttemptRequest,
  snapshot: AttemptTransactionSnapshot,
): SendAttemptResult<{ readonly binding: SendAttemptBinding; readonly quotaDate: string }> {
  try {
    if (!request || ![request.requestId, request.draftId, request.expectedRevision].every(text)) return failure("invalid_request");
    if (!snapshot || snapshot.source !== "locked_transaction" || parseInstant(snapshot.now) === null) return failure("unavailable");
    const { actor, mail } = snapshot;
    if (!actor || !["pr_lead", "member"].includes(actor.role)) return failure("access_denied");
    if (!mail || mail.draft.clubId !== actor.clubId || mail.draft.id !== request.draftId) return failure("not_found");
    if (request.expectedRevision !== mail.draft.revision) return failure("version_conflict");
    if (evaluateSendGuards({ actor, draft: mail.draft, review: mail.review, vendor: mail.vendor }).status !== "guards_passed") {
      return failure("guards");
    }
    const current = serializeDraftVersion(mail.draft);
    const approved = mail.review ? serializeDraftVersion(mail.review.snapshot) : null;
    const matches = (v: ExpectedDraftVersion | null, sha: string) => Boolean(v &&
      v.clubId === actor.clubId && v.draftId === mail.draft.id && v.draftRevision === mail.draft.revision &&
      /^[a-f0-9]{64}$/.test(v.sha256) && v.sha256 === sha);
    if (!current.ok || !approved?.ok || current.value.sha256 !== approved.value.sha256 ||
      !matches(mail.currentVersion, current.value.sha256) || !matches(mail.approvedVersion, current.value.sha256)) {
      return failure("digest_mismatch");
    }
    const preSend = checkPreSend({ ...mail.preSend, draft: mail.draft });
    if (preSend.status !== "pass" || !text(preSend.referenceRevision) || !text(mail.draft.event.id)) return failure("pre_send");
    if (![snapshot.requestSeen, snapshot.draftInFlight, snapshot.draftAlreadySent].every(v => typeof v === "boolean")) {
      return failure("unavailable");
    }
    if (snapshot.requestSeen) return failure("duplicate_request");
    if (snapshot.draftInFlight) return failure("attempt_pending");
    if (snapshot.draftAlreadySent) return failure("already_sent");
    const quotaDate = toTaipeiDate(snapshot.now)!;
    const quota = snapshot.quota;
    if (!quota || quota.complete !== true || quota.date !== quotaDate || !Number.isSafeInteger(quota.used) || quota.used < 0) {
      return failure("quota_unconfirmed");
    }
    if (quota.used >= DAILY_SEND_LIMIT) return failure("quota_full");
    return Object.freeze({ ok: true, value: Object.freeze({ quotaDate, binding: Object.freeze({
      actorId: actor.id, clubId: actor.clubId, draftId: mail.draft.id, draftRevision: mail.draft.revision,
      vendorId: mail.draft.vendor.id!, vendorRevision: mail.vendor!.revision, eventId: mail.draft.event.id,
      referenceRevision: preSend.referenceRevision, sha256: current.value.sha256,
    }) }) });
  } catch { return failure("unavailable"); }
}
