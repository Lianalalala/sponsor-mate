// 內部實作；正式匯入 delivery.ts，沒有公開 API／Server Action。
import { serializeDraftVersion } from "../mail-storage/version-envelope.ts";
import { parseInstant } from "../rules/time.ts";
import { buildMailMime, type AttachmentVersionSource } from "./mime.ts";
import { preDispatchNotSentEvidence, validGmailMessageId } from "./result-checks.ts";
import type { ClubDeliveryDependencies } from "./club-delivery-deps.ts";
import type { GmailSentEvidence, MailSendAttempt, MailSendAttemptStore, RegisteredGmailAdapter,
  SendAttemptExecution, SendAttemptResult, SendUnknownCause } from "./attempts.ts";

/** 與既有 ClubTokenProvider 相容；保留型別供接線使用，不在 Adapter 讀取 OAuth／Session／Neon。 */
export interface ClubMailTokenProvider { getAccessToken(clubId: string): Promise<string> }
export interface ClubSenderSource {
  /** 從同社團 club_connection 的可信 Google 身分讀取，不接受前端 From。 */
  loadSender(clubId: string): Promise<{ readonly clubId: string; readonly email: string }>;
}
/**
 * 正式 markSendSent 必須在同一 Neon 交易保存 API 成功證據／時間、sent 與固定 mailId 的待回寫工作。
 * 本接口只延伸既有 Store 的持久化責任；沒有 SQL 實作，型別不能證明交易保證。
 */
export interface MailDeliveryStore extends MailSendAttemptStore {
  markSendSent(execution: SendAttemptExecution, evidence: GmailSentEvidence): Promise<SendAttemptResult<MailSendAttempt>>;
}
const unavailable = (): SendAttemptResult<never> => ({ ok: false, code: "unavailable" });
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
export { validGmailMessageId } from "./result-checks.ts";
function freeze<T>(value: T): T {
  if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

export function createRegisteredGmailAdapter(deps: {
  readonly store: MailDeliveryStore;
  readonly getAccessToken: ClubDeliveryDependencies["getAccessToken"];
  readonly senderSource: ClubSenderSource;
  readonly attachments: AttachmentVersionSource;
  /** 必須為單次 HTTP transport；不得傳入有自動重試的 wrapper／SDK。 */
  readonly fetcher: typeof fetch;
}): RegisteredGmailAdapter {
  async function unknown(execution: SendAttemptExecution, cause: SendUnknownCause) {
    try { return await deps.store.markSendUnknown(execution, cause); } catch { return unavailable(); }
  }
  return {
    async sendRegisteredAttempt(request, session) {
      if (!request || Object.keys(request).length !== 1 || !text(request.attemptId) || !text(session?.sessionId)) {
        return { ok: false, code: "invalid_request" };
      }
      const identity = Object.freeze({ attemptId: request.attemptId });
      const trustedSession = Object.freeze({ sessionId: session.sessionId });
      let dispatch;
      try {
        const taken = await deps.store.takeSendAttemptForDispatch(identity, trustedSession);
        if (!taken.ok) return taken;
        dispatch = freeze(structuredClone(taken.value));
      } catch { return unavailable(); }
      const execution = dispatch.execution;
      let raw: string;
      let token: string;
      let approvedSha256: string;
      try {
        const read = await deps.store.readSendAttempt(identity, trustedSession);
        if (!read.ok) throw new Error();
        const attempt = read.value, draft = dispatch.message;
        const encoded = serializeDraftVersion(draft);
        const versionMatches = (version: typeof dispatch.version) => version && version.clubId === execution.clubId &&
          version.draftId === attempt.binding.draftId && version.draftRevision === attempt.binding.draftRevision &&
          version.sha256 === attempt.binding.sha256;
        if (attempt.id !== identity.attemptId || execution.attemptId !== attempt.id || attempt.status !== "sending" ||
          dispatch.source !== "immutable_mail_draft_revision" || !versionMatches(dispatch.version) || !versionMatches(dispatch.approvedVersion) ||
          attempt.version !== execution.version || execution.clubId !== attempt.binding.clubId ||
          draft.clubId !== execution.clubId || draft.id !== attempt.binding.draftId ||
          draft.revision !== attempt.binding.draftRevision || !encoded.ok || encoded.value.sha256 !== attempt.binding.sha256 ||
          dispatch.messageIdHeader !== attempt.messageIdHeader || parseInstant(attempt.updatedAt) === null) throw new Error();
        approvedSha256 = encoded.value.sha256;
        const sender = await deps.senderSource.loadSender(execution.clubId);
        if (sender.clubId !== execution.clubId) throw new Error();
        raw = await buildMailMime({ draft, from: sender.email, messageIdHeader: dispatch.messageIdHeader,
          date: new Date(attempt.updatedAt).toUTCString(), attachments: deps.attachments });
      } catch { return unknown(execution, "interrupted"); }
      try {
        token = await deps.getAccessToken(execution.clubId);
        if (!text(token) || /[\r\n\u0000]/.test(token)) throw new Error();
      } catch (error) {
        const proof = preDispatchNotSentEvidence(execution, error);
        if (proof) {
          try { return await deps.store.markSendPreDispatchFailed(execution, proof); }
          catch { return unavailable(); }
        }
        return unknown(execution, "interrupted");
      }
      try {
        // 附件／Token 載入期間可能已被恢復為 unknown；已失效的 execution 不再開始 HTTP。
        const latest = await deps.store.readSendAttempt(identity, trustedSession);
        if (!latest.ok || latest.value.status !== "sending" || latest.value.version !== execution.version ||
          latest.value.binding.clubId !== execution.clubId || latest.value.binding.sha256 !== approvedSha256) throw new Error();
        // 這是獨立、短暫且必須已 commit 的開始標記，不把 Gmail 包在資料庫交易 callback 裡。
        const begun = await deps.store.beginGmailHttp(execution, trustedSession);
        if (!begun.ok) return begun;
      } catch { return unknown(execution, "interrupted"); }

      let gmailMessageId: string;
      try {
        // 沒有 retry、redirect 或 refresh-and-resend 路徑；最多一次 users.messages.send。
        const response = await deps.fetcher("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ raw }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) return unknown(execution, response.status >= 500 ? "server_error" :
          response.status === 408 ? "timeout" : "interrupted");
        const data: unknown = await response.json();
        if (!data || typeof data !== "object" || !("id" in data) || !validGmailMessageId(data.id)) {
          return unknown(execution, "interrupted");
        }
        gmailMessageId = data.id;
      } catch (error) {
        return unknown(execution, error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)
          ? "timeout" : "network_error");
      }
      // Gmail 已成功。此處結果不明時不能改寫為 failed／再次 HTTP，也不嘗試回滾 sent。
      try {
        const saved = await deps.store.markSendSent(execution, { kind: "gmail_sent", gmailMessageId });
        if (!saved.ok) return saved;
        if (saved.value.status !== "sent" || saved.value.id !== execution.attemptId ||
          saved.value.binding.clubId !== execution.clubId || saved.value.gmailMessageId !== gmailMessageId) return unavailable();
        return saved;
      } catch { return unavailable(); }
    },
  };
}
