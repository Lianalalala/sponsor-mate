// 寄送作業的 Neon Store（蘇的 MailDeliveryStore）。只能在伺服器端 import。
//
// 蘇的 Gmail Adapter 寄一封信會依序呼叫：
//   takeSendAttemptForDispatch（領取一次）→ readSendAttempt（核對）→ beginGmailHttp（記下開始呼叫 Gmail）
//   → 呼叫 Gmail → markSendSent（交易 B：sent＋④Outbox 同一交易）或 markSendUnknown（結果不明）
// 每個方法都是一個短交易，鎖 mail_send_attempt 那一列，用 version 做條件式更新；Gmail 不在任何交易裡。

import { randomUUID } from "node:crypto";

import { sql, type Kysely, type Transaction } from "kysely";

import type { Database } from "../db/index.ts";
import { deserialize } from "../mail-drafts/compose.ts";
import { SEND_ATTEMPT_STALE_AFTER_MS } from "../mail-send/attempt-checks.ts";
import type {
  GmailNotSentEvidence, GmailSentEvidence, MailSendAttempt, PersistedSendDispatch, PreDispatchNotSentEvidence,
  RegisteredMailDispatch, SendAttemptErrorCode, SendAttemptExecution, SendAttemptRequest, SendAttemptResult,
  SendAttemptSession, SendUnknownCause,
} from "../mail-send/attempts.ts";
import type { MailDeliveryStore } from "../mail-send/gmail-adapter.ts";
import { checkGmailSentTransition, verifyPreDispatchNotSentEvidence } from "../mail-send/result-checks.ts";
import type { ExpectedDraftVersion } from "../mail-storage/types.ts";
import { logSendError, readSessionMember, reserveSendAttempt, transactionOf, type LoadSheetReference, type RunTransaction, type SessionMember } from "./reserve.ts";

type Trx = Transaction<Database>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const fail = (code: SendAttemptErrorCode): SendAttemptResult<never> => Object.freeze({ ok: false, code });
const ok = <T>(value: T): SendAttemptResult<T> => Object.freeze({ ok: true, value });

/** ④「信件 ID」：由寄送作業 ID 固定產生，重試也不會變 */
export const mailIdFor = (attemptId: string) => `M-${attemptId}`;

async function lockAttempt(trx: Trx | Kysely<Database>, attemptId: string, clubId: string, lock = true) {
  if (!UUID.test(attemptId)) return null;
  const q = trx
    .selectFrom("mail_send_attempt as a")
    .innerJoin("mail_draft as d", "d.id", "a.draft_id")
    .select([
      "a.id", "a.club_id", "a.draft_id", "a.revision", "a.digest", "a.status", "a.message_id_header", "a.gmail_message_id",
      "a.requested_by", "a.started_at", "a.updated_at", "a.resolution", "a.resolved_by", "a.resolved_at", "a.request_id",
      "a.version", "a.execution_id", "a.execution_version", "a.http_started_at", "a.vendor_revision", "a.reference_revision", "a.finished_at",
      sql<string>`a.quota_date::text`.as("quota_date"),
      "d.vendor_id", "d.activity_id", "d.approved_revision", "d.approved_digest",
      sql<boolean>`now() - a.started_at > ${`${SEND_ATTEMPT_STALE_AFTER_MS} milliseconds`}::interval`.as("stale"),
    ])
    .where("a.id", "=", attemptId)
    .where("a.club_id", "=", clubId);
  return (lock ? q.forUpdate("a") : q).executeTakeFirst();
}
/** 不上鎖地讀一筆寄送作業（④回寫組 SentMailSnapshot 用） */
export const loadAttemptRow = (db: Kysely<Database>, attemptId: string, clubId: string) => lockAttempt(db, attemptId, clubId, false);
type AttemptRow = NonNullable<Awaited<ReturnType<typeof lockAttempt>>>;

const iso = (value: unknown) => (value as Date).toISOString();

export function viewAttempt(row: AttemptRow): MailSendAttempt {
  return Object.freeze({
    id: row.id,
    binding: Object.freeze({
      actorId: row.requested_by, clubId: row.club_id, draftId: row.draft_id, draftRevision: String(row.revision),
      vendorId: row.vendor_id, vendorRevision: row.vendor_revision ?? "", eventId: row.activity_id,
      referenceRevision: row.reference_revision ?? "", sha256: row.digest,
    }),
    requestId: row.request_id, status: row.status, createdAt: iso(row.started_at), updatedAt: iso(row.updated_at),
    quotaDate: row.quota_date, version: row.version, messageIdHeader: row.message_id_header, gmailMessageId: row.gmail_message_id,
    resolution: row.resolution && row.resolved_by && row.resolved_at
      ? Object.freeze({ by: row.resolved_by, at: iso(row.resolved_at), conclusion: row.resolution }) : null,
  });
}

export function persistedDispatch(row: AttemptRow): PersistedSendDispatch | null {
  return row.execution_id && row.execution_version !== null
    ? { executionId: row.execution_id, executionVersion: row.execution_version, httpStarted: row.http_started_at !== null, resultVersion: row.version }
    : null;
}

/** 條件式更新：只有 version 還是剛剛讀到的值才會改到（trigger 另外強制 +1） */
async function update(trx: Trx, row: AttemptRow, values: Record<string, unknown>, bump = true) {
  const done = await trx
    .updateTable("mail_send_attempt")
    .set({ ...values, ...(bump ? { version: row.version + 1 } : {}), updated_at: sql`now()` } as never)
    .where("id", "=", row.id)
    .where("version", "=", row.version)
    .executeTakeFirst();
  if (Number(done.numUpdatedRows) !== 1) throw new Error("attempt_version_changed");
}

const sameExecution = (row: AttemptRow, e: SendAttemptExecution) =>
  row.club_id === e.clubId && row.execution_id === e.executionId && row.execution_version === e.version && row.version === e.version;

async function reloadView(trx: Trx, row: AttemptRow) {
  const fresh = await lockAttempt(trx, row.id, row.club_id);
  return ok(viewAttempt(fresh!));
}

/** 寄送中、目前領取的這一次；其他情況一律 state_conflict（不覆寫別人的結果） */
async function finishExecution(
  runTransaction: RunTransaction, execution: SendAttemptExecution,
  run: (trx: Trx, row: AttemptRow) => Promise<SendAttemptResult<MailSendAttempt>>,
): Promise<SendAttemptResult<MailSendAttempt>> {
  if (!execution || !text(execution.attemptId) || !text(execution.clubId)) return fail("invalid_request");
  try {
    return await runTransaction(async (trx) => {
      const row = await lockAttempt(trx, execution.attemptId, execution.clubId);
      if (!row || row.status !== "sending" || !sameExecution(row, execution)) return fail("state_conflict");
      return run(trx, row);
    });
  } catch (error) {
    logSendError("寄送作業（記錄結果）", error);
    return fail("unavailable");
  }
}

const canSendNow = async (trx: Trx, who: SessionMember) => who.role === "pr_lead" ||
  Boolean((await trx.selectFrom("club").select("members_can_send").where("id", "=", who.clubId).executeTakeFirst())?.members_can_send);

export function createNeonMailSendStore(deps: {
  db: Kysely<Database>;
  loadReference: LoadSheetReference;
  /** 只有 scripts/db-check 會傳；正式用 db.transaction() */
  runTransaction?: RunTransaction;
}): MailDeliveryStore {
  const tx = deps.runTransaction ?? transactionOf(deps.db);

  /** 開啟交易、確認 Session 是登記這封信的人並鎖住那一列 */
  async function withOwnAttempt<T>(
    request: SendAttemptRequest, session: SendAttemptSession,
    run: (trx: Trx, row: AttemptRow, who: SessionMember) => Promise<SendAttemptResult<T>>,
  ): Promise<SendAttemptResult<T>> {
    if (!request || !text(request.attemptId) || !text(session?.sessionId)) return fail("invalid_request");
    try {
      return await tx(async (trx) => {
        const who = await readSessionMember(trx, session.sessionId);
        if (!who) return fail("access_denied");
        const row = await lockAttempt(trx, request.attemptId, who.clubId);
        if (!row) return fail("not_found");
        if (row.requested_by !== who.email || !(await canSendNow(trx, who))) return fail("access_denied");
        return run(trx, row, who);
      });
    } catch (error) {
      logSendError("寄送作業（領取／開始呼叫 Gmail）", error);
      return fail("unavailable");
    }
  }

  return {
    reserveSendAttempt: (request, session) => reserveSendAttempt(tx, deps.loadReference, request, session),

    async readSendAttempt(request, session) {
      if (!request || !text(request.attemptId) || !text(session?.sessionId)) return fail("invalid_request");
      try {
        return await tx(async (trx) => {
          const who = await readSessionMember(trx, session.sessionId);
          if (!who) return fail("access_denied");
          const row = await lockAttempt(trx, request.attemptId, who.clubId);
          if (!row) return fail("not_found");
          // 公關長看得到全社團；組員只看得到自己按的
          if (who.role !== "pr_lead" && row.requested_by !== who.email) return fail("access_denied");
          return ok(viewAttempt(row));
        });
      } catch {
        return fail("unavailable");
      }
    },

    takeSendAttemptForDispatch(request, session) {
      return withOwnAttempt<RegisteredMailDispatch>(request, session, async (trx, row) => {
        if (row.status !== "sending") return fail("state_conflict");
        // 超過 5 分鐘還在 sending：可能已經寄過，只能轉 unknown 等人工確認，不能再寄
        if (row.stale) { await update(trx, row, { status: "unknown", error_code: "stale_sending" }); return fail("state_conflict"); }
        if (row.execution_id !== null) return fail("dispatch_claimed");
        if (row.approved_revision !== row.revision || row.approved_digest !== row.digest) return fail("version_conflict");
        const revision = await trx.selectFrom("mail_draft_revision").select(["content", "digest"])
          .where("draft_id", "=", row.draft_id).where("revision", "=", row.revision).executeTakeFirst();
        const message = revision && revision.digest === row.digest
          ? deserialize(revision, { draftId: row.draft_id, clubId: row.club_id, revision: row.revision }) : null;
        if (!message) return fail("digest_mismatch");

        const executionId = randomUUID(), next = row.version + 1;
        await update(trx, row, { execution_id: executionId, execution_version: next, dispatch_taken_at: sql`now()` });
        const version: ExpectedDraftVersion = { clubId: row.club_id, draftId: row.draft_id, draftRevision: String(row.revision), sha256: row.digest };
        return ok(Object.freeze({
          source: "immutable_mail_draft_revision" as const, version, approvedVersion: version, message,
          messageIdHeader: row.message_id_header,
          execution: Object.freeze({ attemptId: row.id, clubId: row.club_id, executionId, version: next }) as SendAttemptExecution,
        }));
      });
    },

    beginGmailHttp(execution, session) {
      return withOwnAttempt<null>({ attemptId: execution?.attemptId }, session, async (trx, row) => {
        if (row.status !== "sending" || !sameExecution(row, execution) || row.http_started_at !== null) return fail("state_conflict");
        if (row.stale) { await update(trx, row, { status: "unknown", error_code: "stale_sending" }); return fail("state_conflict"); }
        // 領取之後草稿被改（核准被清掉）：還沒呼叫 Gmail，確定沒寄出 → failed，額度釋放
        if (row.approved_revision !== row.revision || row.approved_digest !== row.digest) {
          await update(trx, row, { status: "failed", error_code: "approval_changed", finished_at: sql`now()` });
          return fail("version_conflict");
        }
        await update(trx, row, { http_started_at: sql`now()` }, false);
        return ok(null);
      });
    },

    // 交易 B：sent＋④Outbox 同一個交易；遲到的成功（unknown → sent）也走這裡
    async markSendSent(execution: SendAttemptExecution, evidence: GmailSentEvidence) {
      if (!execution || !text(execution.attemptId) || !text(execution.clubId)) return fail("invalid_request");
      try {
        return await tx(async (trx) => {
          const row = await lockAttempt(trx, execution.attemptId, execution.clubId);
          if (!row) return fail("state_conflict");
          const checked = checkGmailSentTransition(viewAttempt(row), persistedDispatch(row), execution, evidence);
          if (!checked.ok) {
            // 公關長已人工確認過：不覆寫，只留一筆衝突事件
            if (checked.code === "resolution_conflict") {
              await trx.insertInto("mail_send_conflict").values({
                attempt_id: row.id, execution_id: execution.executionId, gmail_message_id: evidence.gmailMessageId, code: "late_success_after_resolution",
              }).execute();
            }
            return checked;
          }
          if (checked.value === "already_sent") return ok(viewAttempt(row));
          await update(trx, row, { status: "sent", gmail_message_id: evidence.gmailMessageId, finished_at: sql`now()`, error_code: null });
          const club = await trx.selectFrom("club").select("spreadsheet_id").where("id", "=", row.club_id).executeTakeFirst();
          await trx.insertInto("mail_writeback_job").values({
            club_id: row.club_id, attempt_id: row.id, mail_id: mailIdFor(row.id), spreadsheet_id: club?.spreadsheet_id ?? null,
          }).execute();
          return reloadView(trx, row);
        });
      } catch (error) {
        // commit 結果不明：Adapter 不會再呼叫 Gmail；這一列會留在 sending／unknown 等人工確認
        logSendError("交易B（寄出成功）", error);
        return fail("unavailable");
      }
    },

    markSendUnknown(execution: SendAttemptExecution, cause: SendUnknownCause) {
      return finishExecution(tx, execution, async (trx, row) => {
        if (!["timeout", "network_error", "server_error", "interrupted"].includes(cause)) return fail("evidence_invalid");
        await update(trx, row, { status: "unknown", error_code: cause });
        return reloadView(trx, row);
      });
    },

    // 目前沒有可信的「Gmail 確定拒收」證據來源（蘇的 Adapter 4xx 也一律當 unknown），所以一律轉 unknown
    markSendFailed(execution: SendAttemptExecution, _evidence: GmailNotSentEvidence) {
      void _evidence;
      return finishExecution(tx, execution, async (trx, row) => {
        await update(trx, row, { status: "unknown", error_code: "rejection_unverified" });
        return fail("evidence_invalid");
      });
    },

    // 換 token 時 Google 回 invalid_grant、而且還沒開始呼叫 Gmail：確定沒寄出
    markSendPreDispatchFailed(execution: SendAttemptExecution, evidence: PreDispatchNotSentEvidence) {
      return finishExecution(tx, execution, async (trx, row) => {
        if (row.http_started_at !== null || !verifyPreDispatchNotSentEvidence(execution, evidence)) {
          await update(trx, row, { status: "unknown", error_code: "pre_dispatch_unverified" });
          return fail("evidence_invalid");
        }
        await update(trx, row, { status: "failed", error_code: "oauth_invalid_grant", finished_at: sql`now()` });
        return reloadView(trx, row);
      });
    },

    // 今天跑通流程用不到（出錯時才用），之後再做
    async resolveUnknownAttempt() { return fail("unavailable"); },
    async recoverStaleSendingAttempt() { return fail("unavailable"); },
  };
}

/** Gmail 的寄件人：社團連接的 Google 帳號（不接受前端指定 From） */
export function clubSenderSource(db: Kysely<Database>) {
  return {
    async loadSender(clubId: string) {
      const row = await db.selectFrom("club_connection").select(["club_id", "google_email"])
        .where("club_id", "=", clubId).where("revoked_at", "is", null).executeTakeFirst();
      if (!row) throw new Error("club_not_connected");
      return { clubId: row.club_id, email: row.google_email };
    },
  };
}
