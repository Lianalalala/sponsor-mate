// 可信伺服器與離線測試共用的純檢查；不認證來源、不保留額度，也不寄信。
import { checkPreSend, type PreSendInput } from "../pre-send/index.ts";
import { evaluateDailyQuota, type MailRecord } from "../rules/index.ts";
import { evaluateSendGuards, type SendGuardBinding, type SendGuardInput } from "./guards.ts";

export interface PreflightHistory {
  readonly clubId: string;
  /** loader 須讀取同社團完整歷史，不能拿單一草稿／活動的篩選結果宣告 complete。 */
  readonly completeness: "complete" | "unknown";
  readonly records: readonly MailRecord[];
}

export interface MailSendPreflightInput extends SendGuardInput {
  /** 後端完成 Session／成員驗證及社團資料載入後提供；不能接受 request body 自報。 */
  readonly source: "trusted_server" | "untrusted";
  readonly preSend: Omit<PreSendInput, "draft">;
  readonly history: PreflightHistory;
  readonly now: string;
}

export interface MailSendPreflightBinding extends SendGuardBinding {
  readonly actorId: string;
  readonly eventId: string;
  readonly referenceRevision: string;
}

export type MailSendPreflightReason =
  | "invalid_input" | "untrusted_source" | "guards" | "pre_send"
  | "history_unconfirmed" | "quota" | "dependency_or_check_failed";

export type MailSendPreflightResult =
  | { readonly status: "blocked"; readonly scope: "before_atomic_reservation"; readonly reason: MailSendPreflightReason }
  | { readonly status: "prechecked"; readonly scope: "before_atomic_reservation"; readonly binding: MailSendPreflightBinding };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const scope = "before_atomic_reservation" as const;
const blocked = (reason: MailSendPreflightReason): MailSendPreflightResult =>
  Object.freeze({ status: "blocked", scope, reason });

/**
 * 每次準備寄送都以最新可信資料重新呼叫。只組合既有 E01／E02、寄前檢核及額度規則。
 * source／completeness 是伺服器依賴契約，不是來源認證；本函式不能作為公開 API 或授權邊界。
 * 呼叫端另須保存 reconcileReview 的失效結果；這裡不寫入或回傳審核快照。
 * prechecked 不是寄送許可。Neon 交易仍須重查版本／核准、E01／E02、占額度及登記作業；
 * 本結果不得直接傳給 Gmail adapter，也不能取代寄送中的重入與 unknown 阻擋。
 */
export function checkMailSendPreflight(input: MailSendPreflightInput): MailSendPreflightResult {
  try {
    if (!record(input)) return blocked("invalid_input");
    if (input.source !== "trusted_server") return blocked("untrusted_source");

    const guards = evaluateSendGuards(input);
    if (guards.status !== "guards_passed") return blocked("guards");
    const preSend = checkPreSend({ ...input.preSend, draft: input.draft });
    if (preSend.status !== "pass" || !text(preSend.referenceRevision) || !text(input.draft.event.id)) {
      return blocked("pre_send");
    }

    const history = input.history;
    if (!record(history) || history.clubId !== guards.binding.clubId || history.completeness !== "complete" ||
      !Array.isArray(history.records) || !Array.from(history.records).every((mail) =>
        record(mail) && mail.clubId === guards.binding.clubId)) {
      return blocked("history_unconfirmed");
    }
    const quota = evaluateDailyQuota({ clubId: guards.binding.clubId, mails: history.records, now: input.now });
    if (quota.shouldPause) return blocked("quota");

    return Object.freeze({
      status: "prechecked", scope,
      binding: Object.freeze({
        ...guards.binding, actorId: input.actor!.id, eventId: input.draft.event.id,
        referenceRevision: preSend.referenceRevision,
      }),
    });
  } catch {
    return blocked("dependency_or_check_failed");
  }
}
