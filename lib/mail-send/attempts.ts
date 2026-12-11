// D-033 的伺服器內部契約；不是 SQL schema、認證機制或可公開呼叫的 API。
import type { MailReview, ReviewDraft } from "../mail-review/types.ts";
import type { ExpectedDraftVersion } from "../mail-storage/types.ts";
import type { MemberRole } from "../members.ts";
import type { PreSendInput } from "../pre-send/types.ts";
import type { SendGuardActor, SendGuardVendor } from "./guards.ts";
import type { AttemptQuotaSnapshot as TrustedAttemptQuotaSnapshot } from "../rules/daily-limit.ts";
import type { MailSendPreflightBinding } from "./preflight.ts";

/** 只由伺服器驗證登入後取得；不是 Cookie／token，不得從 request body 取得。 */
export interface SendAttemptSession { readonly sessionId: string }

/** 公開操作的識別資料；expectedRevision 只是競爭檢查，沒有核准或寄送權限。 */
export interface ReserveSendAttemptRequest {
  readonly requestId: string;
  readonly draftId: string;
  readonly expectedRevision: string;
}
export interface SendAttemptRequest { readonly attemptId: string }

/** 交易內重新驗證 Session／目前成員取得；權限由 D-034 的正式服務決定。 */
export interface CurrentAttemptActor extends SendGuardActor {
  readonly role: MemberRole;
  readonly canReadAttempts: boolean;
}

export interface CurrentAttemptMail {
  readonly draft: ReviewDraft;
  readonly review: MailReview | null;
  /** 可信索引；sha256 使用既有 serializeDraftVersion 的 envelope 位元組格式。 */
  readonly currentVersion: ExpectedDraftVersion;
  readonly approvedVersion: ExpectedDraftVersion | null;
  readonly vendor: SendGuardVendor | null;
  readonly preSend: Omit<PreSendInput, "draft">;
}

/** Adapter 在鎖內取得；不是呼叫端可自報的計數，也不能只統計目前活動／草稿。 */
export type AttemptQuotaSnapshot = TrustedAttemptQuotaSnapshot;

export interface AttemptTransactionSnapshot {
  readonly source: "locked_transaction";
  readonly actor: CurrentAttemptActor | null;
  readonly mail: CurrentAttemptMail | null;
  readonly quota: AttemptQuotaSnapshot | null;
  readonly requestSeen: boolean;
  readonly draftInFlight: boolean;
  /** 不授權以改版繞過同一封已寄信的防重複；已寄草稿再次寄送規則另待確認。 */
  readonly draftAlreadySent: boolean;
  readonly now: string;
}

export interface SendAttemptBinding extends MailSendPreflightBinding { readonly sha256: string }
export type SendAttemptStatus = "sending" | "sent" | "failed" | "unknown";
export type UnknownConclusion = "confirmed_sent" | "confirmed_not_sent";
export interface UnknownResolution {
  readonly by: string;
  readonly at: string;
  readonly conclusion: UnknownConclusion;
}

/** 伺服器內部最小紀錄，不含信件內容／Email／憑證。不是 dispatch 授權。 */
export interface MailSendAttempt {
  readonly id: string;
  readonly binding: SendAttemptBinding;
  readonly requestId: string;
  readonly status: SendAttemptStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly quotaDate: string;
  readonly version: number;
  readonly messageIdHeader: string;
  readonly gmailMessageId: string | null;
  readonly resolution: UnknownResolution | null;
}

export type SendAttemptErrorCode = "invalid_request" | "access_denied" | "not_found" |
  "version_conflict" | "guards" | "pre_send" | "digest_mismatch" | "quota_unconfirmed" |
  "quota_full" | "duplicate_request" | "attempt_pending" | "already_sent" |
  "state_conflict" | "dispatch_claimed" | "not_stale" | "evidence_invalid" | "resolution_conflict" | "unavailable";
export type SendAttemptResult<T> = { readonly ok: true; readonly value: T } |
  { readonly ok: false; readonly code: SendAttemptErrorCode };

declare const executionBrand: unique symbol;
/** 只能由成功的單次 dispatch 領取產生；型別品牌不是執行期認證，禁止序列化給前端。 */
export interface SendAttemptExecution {
  readonly [executionBrand]: true;
  readonly attemptId: string;
  readonly clubId: string;
  readonly executionId: string;
  readonly version: number;
}
/** DAL 保存的不可變 Dispatch 身分及可接收結果的目前版本；不能由 worker 自報。 */
export interface PersistedSendDispatch {
  readonly executionId: string;
  readonly executionVersion: number;
  readonly httpStarted: boolean;
  /** 只由同次 sending／unknown／sent 的合法條件更新維護；人工結論另查 resolution。 */
  readonly resultVersion: number;
}
declare const preDispatchBrand: unique symbol;
/** 不可 JSON／structuredClone 重建的 live 後端證據；Store 先驗證再保存固定原因與綁定。 */
export interface PreDispatchNotSentEvidence {
  readonly [preDispatchBrand]: true;
  readonly kind: "pre_dispatch_not_sent";
  readonly reason: "oauth_invalid_grant";
}
export interface RegisteredMailDispatch {
  /** Store 從可信不可變 mail_draft_revision 載入；此標記本身不是認證。 */
  readonly source: "immutable_mail_draft_revision";
  readonly version: ExpectedDraftVersion;
  /** 對應正式 approved_revision／approved_digest；完整社團、草稿、revision、SHA 均須相同。 */
  readonly approvedVersion: ExpectedDraftVersion;
  readonly execution: SendAttemptExecution;
  /** 從登記時綁定的不可變核准版本重新載入，不接受任意草稿。 */
  readonly message: ReviewDraft;
  readonly messageIdHeader: string;
}

/** 僅 Gmail adapter 讀取確切回應後組裝；不是 UI 自報的寄出結果。 */
export interface GmailSentEvidence { readonly kind: "gmail_sent"; readonly gmailMessageId: string }
/**
 * rejectionEvidenceId 指向可信後端已核實「確定未寄出」的證據；不能只靠 HTTP 4xx。
 * Store 須獨立解析參照，核對實際回應與 attempt／club／execution／version 的綁定。
 * ID、kind 或前端自報 verified 不是證據；來源不明只能轉 unknown。
 * 證據保存與分類由正式 Adapter 確認；這不是新增資料表或公開 API。
 */
export interface GmailNotSentEvidence {
  readonly kind: "gmail_rejected";
  readonly httpStatus: number;
  readonly rejectionEvidenceId: string;
}
export type SendUnknownCause = "timeout" | "network_error" | "server_error" | "interrupted";
export interface ResolveUnknownAttemptRequest extends SendAttemptRequest { readonly conclusion: UnknownConclusion }

/**
 * 所有方法皆在 server-only DAL 邊界後使用。前端只可提供 request 的識別／人工結論。
 * reserve 必須在同一交易鎖 club、重查 Session／成員／版本／核准／E01／E02／額度及既有作業，
 * 並原子插入 sending 後提交，才能回 ok；commit 結果不明時不得 dispatch 或自動重試。
 */
export interface MailSendAttemptStore {
  reserveSendAttempt(request: ReserveSendAttemptRequest, session: SendAttemptSession): Promise<SendAttemptResult<MailSendAttempt>>;
  readSendAttempt(request: SendAttemptRequest, session: SendAttemptSession): Promise<SendAttemptResult<MailSendAttempt>>;
  /** 原子單次領取，重查 Session／權限／綁定與五分鐘時限；超時只轉 unknown，重複領取阻擋。 */
  takeSendAttemptForDispatch(request: SendAttemptRequest, session: SendAttemptSession): Promise<SendAttemptResult<RegisteredMailDispatch>>;
  /** HTTP 前原子消耗一次開始權；鎖內重核權限、execution、版本與五分鐘時限，commit 不明不得 HTTP。 */
  beginGmailHttp(execution: SendAttemptExecution, session: SendAttemptSession): Promise<SendAttemptResult<null>>;
  /** 獨立驗證 live invalid_grant 證據及同次 execution，且 httpStarted=false；原子保存 failed，不偽造 Gmail 4xx。 */
  markSendPreDispatchFailed(execution: SendAttemptExecution, evidence: PreDispatchNotSentEvidence): Promise<SendAttemptResult<MailSendAttempt>>;
  /**
   * 交易B：sending→sent 或 resolution=NULL 的 unknown→sent，原子建立唯一④outbox。
   * 原 executionId／executionVersion 必須一致，核對合法恢復後的 resultVersion 作 CAS；不得只取消 version 檢查。
   * 人工結論不得覆寫，保存衝突事件並回 resolution_conflict。相同 API ID 重放不得新增 outbox。
   */
  markSendSent(execution: SendAttemptExecution, evidence: GmailSentEvidence): Promise<SendAttemptResult<MailSendAttempt>>;
  /** 獨立重查拒絕證據；有效 execution 的證據不足時轉 unknown 並回 evidence_invalid，不重試。 */
  markSendFailed(execution: SendAttemptExecution, evidence: GmailNotSentEvidence): Promise<SendAttemptResult<MailSendAttempt>>;
  markSendUnknown(execution: SendAttemptExecution, cause: SendUnknownCause): Promise<SendAttemptResult<MailSendAttempt>>;
  /**
   * 只可由目前仍有權限的同社團公關長處理 unknown，時間／處理者由後端保存。
   * confirmed_not_sent → failed + resolution（釋放額度，保留有效核准）；confirmed_sent → sent + resolution。
   * 不偽造 Gmail API ID；人工結論後舊 worker 不得覆寫，遲到結果須保存衝突事件。
   * 再次寄件必須新 requestId、新作業並重查所有寄前條件，不能自動重送。
   */
  resolveUnknownAttempt(request: ResolveUnknownAttemptRequest, session: SendAttemptSession): Promise<SendAttemptResult<MailSendAttempt>>;
  /** 授權的恢復入口：嚴格超過五分鐘只轉 unknown，不釋放、不重送。批次系統權限另待確認。 */
  recoverStaleSendingAttempt(request: SendAttemptRequest, session: SendAttemptSession): Promise<SendAttemptResult<MailSendAttempt>>;
}

/**
 * 本輪只定義接口，不提供實作。每次呼叫均須在內部 takeSendAttemptForDispatch，
 * 只可使用 Store 成功單次領取的封包，並保存結果；重放識別不會再次寄送。
 * 不接受呼叫端傳來的 ReviewDraft／prechecked／RegisteredMailDispatch。
 */
export interface RegisteredGmailAdapter {
  sendRegisteredAttempt(request: SendAttemptRequest, session: SendAttemptSession): Promise<SendAttemptResult<MailSendAttempt>>;
}
