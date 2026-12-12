import { inspectClubMails } from "./history.ts";
import { parseInstant, toTaipeiDate } from "./time.ts";
import type { MailRecord, RuleIssue, RuleReason } from "./types.ts";

// 既有產品規則，不是 Google API 的服務上限。
export const DAILY_SEND_LIMIT = 30;

/** 可信 DAL 讀取；保留額度時須在鎖內重查，不接受前端計數，也不將④相加。 */
export interface AttemptQuotaSnapshot {
  readonly source: "mail_send_attempt";
  readonly clubId: string;
  readonly date: string;
  /** sent 與仍占用的 sending／unknown；failed（含 confirmed_not_sent）不計。 */
  readonly used: number;
  readonly complete: boolean;
}
export function evaluateAttemptQuota(input: { clubId: string; now: string; quota: AttemptQuotaSnapshot | null }) {
  const date = toTaipeiDate(input.now), quota = input.quota;
  const valid = Boolean(typeof input.clubId === "string" && input.clubId.trim() && date && quota && quota.source === "mail_send_attempt" &&
    quota.clubId === input.clubId && quota.complete === true && quota.date === date &&
    Number.isSafeInteger(quota.used) && quota.used >= 0);
  return Object.freeze({ date, used: valid ? quota!.used : null,
    remaining: valid ? Math.max(0, DAILY_SEND_LIMIT - quota!.used) : 0,
    status: !valid ? "unconfirmed" as const : quota!.used >= DAILY_SEND_LIMIT ? "full" as const : "available" as const });
}

export function evaluateDailyQuota(input: {
  readonly clubId: string;
  readonly mails: readonly MailRecord[];
  readonly now: string;
  readonly attemptQuota?: AttemptQuotaSnapshot | null;
}) {
  const inspected = inspectClubMails(input.mails, input.clubId);
  const issues: RuleIssue[] = [...inspected.issues];
  const now = parseInstant(input.now);
  const date = toTaipeiDate(input.now);
  if (now === null) issues.push({ code: "invalid_time", message: "目前時間無效，無法確認今日寄件數。" });
  let sentToday = 0;
  for (const mail of inspected.successes) {
    const sentAt = parseInstant(mail.sentAt);
    if (sentAt === null || now === null) continue;
    if (sentAt > now) issues.push({ code: "future_time", recordId: mail.id, message: "成功寄件時間在未來，須先核對。" });
    else if (toTaipeiDate(mail.sentAt!) === date) sentToday++;
  }
  const authoritative = input.attemptQuota !== undefined;
  const checked = authoritative ? evaluateAttemptQuota({ clubId: input.clubId, now: input.now, quota: input.attemptQuota! }) : null;
  if (checked?.status === "unconfirmed") issues.push({ code: "missing_evidence", message: "Attempt 額度來源不完整或綁定不符。" });
  // 未提供 Attempt 時只是④歷史估計，正式 Preflight／reserve 不使用此 fallback。
  const used = checked ? checked.used : sentToday + inspected.unresolvedCount;
  const requiresReconciliation = issues.length > 0 || inspected.unresolvedCount > 0;
  const reasons: RuleReason[] = [];
  if (used !== null && used >= DAILY_SEND_LIMIT) reasons.push({ code: "daily_limit", message: "已達本社團每日 30 封占用額度上限（含未決寄件）。" });
  if (inspected.unresolvedCount > 0) reasons.push({ code: "unresolved_send", message: "未決寄件須核對並占額度，只阻擋同一封草稿；不自動重寄。" });
  if (issues.length > 0) reasons.push({ code: "data_review", message: "寄件資料不完整或矛盾，額度需先人工核對。" });
  return { date, limit: DAILY_SEND_LIMIT, sentToday,
    used, source: authoritative ? "mail_send_attempt" as const : "sheet_history_estimate" as const,
    remaining: used === null ? 0 : Math.max(0, DAILY_SEND_LIMIT - used),
    unresolvedCount: inspected.unresolvedCount, requiresReconciliation,
    shouldPause: used === null || used >= DAILY_SEND_LIMIT || issues.length > 0, reasons, issues };
}
