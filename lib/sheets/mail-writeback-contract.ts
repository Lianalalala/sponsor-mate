import type { ApprovedMailReview, AttachmentMetadata, ReviewDraft } from "../mail-review/types.ts";
import type { ExpectedDraftVersion } from "../mail-storage/types.ts";
import type { GmailSentEvidence, MailSendAttempt, PersistedSendDispatch, SendAttemptExecution, SendAttemptRequest,
  SendAttemptSession } from "../mail-send/attempts.ts";
import type { AttachmentVersionRequest } from "../mail-send/mime.ts";

/** DAL 讀取已持久化的 sent、API evidence、核准版本與關聯；不是前端可提交的 DTO。 */
export interface SentMailSnapshot {
  readonly source: "persisted_sent";
  readonly attempt: MailSendAttempt;
  readonly execution: SendAttemptExecution;
  /** 交易B持久化的原 execution 身分、HTTP開始記號與已成功更新的結果版本。 */
  readonly dispatch: PersistedSendDispatch;
  readonly evidence: GmailSentEvidence;
  readonly sentAt: string;
  readonly mailId: string;
  readonly draft: ReviewDraft;
  readonly review: ApprovedMailReview;
  readonly relation: { readonly clubId: string; readonly recordId: string; readonly vendorId: string; readonly eventId: string };
  /** 必須是已存在、可存取的受控版本參照；缺少時保留待回寫，不能虛構 Drive 封存。 */
  readonly contentVersion: (ExpectedDraftVersion & { readonly reference: string }) | null;
  readonly attachmentVersions: readonly (AttachmentVersionRequest & AttachmentMetadata)[];
  readonly kind: "首次邀約" | "催信" | "其他外寄";
  readonly summary: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}
/** 純伺服器工作識別。claimId／version 須由持久化 Store 驗證，型別不是認證。 */
export interface MailWritebackExecution {
  readonly jobId: string;
  readonly attemptId: string;
  readonly clubId: string;
  readonly mailId: string;
  readonly spreadsheetId: string;
  readonly claimId: string;
  readonly version: number;
}
export interface MailWritebackClaim {
  readonly execution: MailWritebackExecution;
  /** 曾經 beginAppend，包含逾時／worker 中斷者，永遠只能 reconcile_only。 */
  readonly action: "append_once" | "reconcile_only";
  readonly snapshot: SentMailSnapshot;
  /** 由可信 DAL 根據社團解析並綁定工作；不接受前端 spreadsheetId。 */
  readonly sheet: { readonly clubId: string; readonly spreadsheetId: string };
}
export type MailWritebackCode = "invalid_request" | "access_denied" | "busy" | "unavailable" |
  "invalid_sent" | "missing_reference" | "invalid_metadata" | "schema_mismatch" | "row_conflict" | "binding_conflict" | "write_unconfirmed";
export type MailWritebackOutcome = {
  readonly status: "complete" | "pending" | "unknown" | "conflict";
  readonly code?: MailWritebackCode;
};
export type MailWritebackResult = MailWritebackOutcome | { readonly status: "blocked"; readonly code: MailWritebackCode };
export type MailWritebackClaimResult = { readonly status: "claimed"; readonly value: MailWritebackClaim } |
  { readonly status: "complete" } | { readonly status: "blocked"; readonly code: MailWritebackCode };

/** Store 持久化狀態；worker 的 unknown／conflict 都必須保存為 needs_review。 */
export function writebackPersistenceState(outcome: MailWritebackOutcome): "complete" | "pending" | "needs_review" {
  return outcome.status === "complete" ? "complete" : outcome.status === "pending" ? "pending" : "needs_review";
}
export type WritebackTrigger = "after_sent_commit" | "authorized_retry";
export interface CommittedWritebackJob {
  readonly source: "committed_sent_outbox";
  readonly status: "pending" | "needs_review";
  readonly attemptId: string;
  readonly jobId: string;
  readonly clubId: string;
  readonly mailId: string;
  readonly spreadsheetId: string;
}
/** 只讀接線接口，不實作 claim／lease／Outbox。必須從交易B已提交的 sent＋唯一 outbox 讀取。 */
export interface MailWritebackKickoffStore {
  /** 獨立讀取 committed 資料，重查 Session／目前社團／觸發權限；人工重試須有管理能力。 */
  readCommittedOutbox(request: SendAttemptRequest, session: SendAttemptSession, trigger: WritebackTrigger): Promise<
    { readonly status: "ready"; readonly job: CommittedWritebackJob } |
    { readonly status: "complete" } | { readonly status: "blocked"; readonly code: MailWritebackCode }
  >;
}

/**
 * Neon 接線契約，尚無正式實作。markSendSent 須同交易建立固定 mailId 的 pending 工作，避免 sent 後中斷漏補償。
 * 唯一鍵至少涵蓋 (clubId, mailId)、attemptId；所有 worker 與欄位修改者採一致鎖順序。
 * claim 重新驗證 Session／目前社團／能力，交易內載入 sent 證據、PersistedSendDispatch 與同社團 Sheet 關聯，只准一個 worker 持有 claim。
 * beginAppend 原子核對 claim／version／完整 binding 及目前 club.spreadsheet_id，保存 row SHA-256 並不可逆消耗一次 append 權。
 * Worker 另以注入的 getSpreadsheetId 在 Google 操作前重查；不一致停止，不能藉此遷移工作到另一份 Sheet。
 * 不可因 lease 到期、讀回缺列或 finish 失敗而重新授予 append；可能遲到的原 Google 請求仍會完成。
 * 新 claim 須使舊 version 失效；已開始的工作只可 reconcile_only，未曾開始的 pending 才可再次處理。
 * finish 為條件式持久化，不可修改寄送作業 sent；unknown/conflict 必須保存 needs_review，無自動重寄或盲目 append。
 */
export interface MailWritebackStore {
  claim(request: SendAttemptRequest, session: SendAttemptSession): Promise<MailWritebackClaimResult>;
  beginAppend(execution: MailWritebackExecution, rowSha256: string): Promise<boolean>;
  finish(execution: MailWritebackExecution, outcome: MailWritebackOutcome): Promise<boolean>;
}
