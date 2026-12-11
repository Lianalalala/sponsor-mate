// 僅提供純條件／live 證據核對。正式 Store 仍須在自己的交易內重新載入並 conditional UPDATE。
import { isInvalidGrantTokenFailure } from "../club-connect/access-token.ts";
import type { GmailSentEvidence, MailSendAttempt, PersistedSendDispatch, PreDispatchNotSentEvidence,
  SendAttemptExecution, SendAttemptResult } from "./attempts.ts";

const preDispatchProofs = new WeakMap<object, { execution: SendAttemptExecution; error: unknown }>();
export const validGmailMessageId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const same = (a: SendAttemptExecution, b: SendAttemptExecution) => a.attemptId === b.attemptId && a.clubId === b.clubId &&
  a.executionId === b.executionId && a.version === b.version;

/** 只在 getAccessToken 拋出已核實的同社團 invalid_grant 時使用；不能拿 HTTP 4xx 來建證據。 */
export function preDispatchNotSentEvidence(execution: SendAttemptExecution, error: unknown): PreDispatchNotSentEvidence | null {
  if (!isInvalidGrantTokenFailure(error, execution.clubId)) return null;
  const proof = Object.freeze({ kind: "pre_dispatch_not_sent", reason: "oauth_invalid_grant" }) as PreDispatchNotSentEvidence;
  preDispatchProofs.set(proof, { execution: Object.freeze({ ...execution }), error });
  return proof;
}
export function verifyPreDispatchNotSentEvidence(execution: SendAttemptExecution, proof: PreDispatchNotSentEvidence): boolean {
  if (!proof || typeof proof !== "object") return false;
  const saved = preDispatchProofs.get(proof);
  return Boolean(saved && same(saved.execution, execution) && isInvalidGrantTokenFailure(saved.error, execution.clubId));
}

/** dispatch 必須是 DAL 讀到的原始 execution 記錄，resultVersion 不能由這次呼叫參數填入。 */
export function checkGmailSentTransition(attempt: MailSendAttempt, dispatch: PersistedSendDispatch | null,
  execution: SendAttemptExecution, evidence: GmailSentEvidence): SendAttemptResult<"sent" | "already_sent"> {
  const fail = (code: "state_conflict" | "evidence_invalid" | "resolution_conflict"): SendAttemptResult<never> => ({ ok: false, code });
  if (!dispatch || !execution || attempt.id !== execution.attemptId || attempt.binding.clubId !== execution.clubId ||
    !execution.executionId || dispatch.executionId !== execution.executionId || dispatch.executionVersion !== execution.version ||
    !Number.isSafeInteger(execution.version) || execution.version < 1 || dispatch.httpStarted !== true) return fail("state_conflict");
  if (evidence?.kind !== "gmail_sent" || !validGmailMessageId(evidence.gmailMessageId)) return fail("evidence_invalid");
  // 先核對不可變 execution，再辨識人工衝突。人工處理通常也推進 row version，不能因此漏掉衝突事件。
  if (attempt.resolution !== null) return fail("resolution_conflict");
  if (dispatch.resultVersion !== attempt.version || !Number.isSafeInteger(attempt.version) || attempt.version < execution.version ||
    (attempt.status === "sending" && attempt.version !== execution.version) ||
    (attempt.status !== "sending" && attempt.version <= execution.version)) return fail("state_conflict");
  if (attempt.status === "sent") return attempt.gmailMessageId === evidence.gmailMessageId
    ? { ok: true, value: "already_sent" } : fail("state_conflict");
  if (!["sending", "unknown"].includes(attempt.status) || attempt.gmailMessageId !== null) return fail("state_conflict");
  return { ok: true, value: "sent" };
}
