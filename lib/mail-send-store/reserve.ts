// 交易 A：登記寄送作業（D-033；蘇的 MailSendAttemptStore.reserveSendAttempt）。只能在伺服器端 import。
//
// 順序：
//   鎖外：用 Session 找出操作者與社團 → 讀草稿是哪家廠商、哪個活動 → 讀社團試算表①②
//         （Google API 較慢，不放在鎖裡，避免同社團其他人一起卡住）
//   交易：鎖 club → 鎖 mail_draft → 重讀 Session／成員／草稿／核准／額度
//         → 重跑完整 checkMailSendPreflight 與 checkAttemptReservation → 新增 sending
// commit 成功才回傳 ok；任何失敗都不會有 sending 列，也就不會呼叫 Gmail。

import { randomUUID } from "node:crypto";

import { sql, type Kysely, type Transaction } from "kysely";

import type { Database } from "../db/index.ts";
import { deserialize } from "../mail-drafts/compose.ts";
import { checkAttemptReservation } from "../mail-send/attempt-checks.ts";
import type {
  CurrentAttemptActor, MailSendAttempt, ReserveSendAttemptRequest, SendAttemptErrorCode,
  SendAttemptResult, SendAttemptSession,
} from "../mail-send/attempts.ts";
import { checkMailSendPreflight, type MailSendPreflightReason } from "../mail-send/preflight.ts";
import { checkPreSend } from "../pre-send/index.ts";
import type { MemberRole } from "../members.ts";
import type { ExpectedDraftVersion } from "../mail-storage/types.ts";
import { toTaipeiDate } from "../rules/time.ts";
import { buildSendReference, type SheetReference } from "./reference.ts";
import { approvedReviewFrom, type ReviewEventRow } from "./review.ts";

type Db = Kysely<Database> | Transaction<Database>;
/** 開一個交易執行 fn。正式用 db.transaction()；scripts/db-check 傳入自己的交易（跑完整個取消） */
export type RunTransaction = <T>(fn: (trx: Transaction<Database>) => Promise<T>) => Promise<T>;
export const transactionOf = (db: Kysely<Database>): RunTransaction => (fn) => db.transaction().execute(fn);

export interface SessionMember {
  readonly userId: string;
  /** 一律小寫；寄送作業的 requested_by、審核事件的 actor 都用 Email（跟 lib/mail-drafts 一致） */
  readonly email: string;
  readonly clubId: string;
  readonly role: MemberRole;
}

/** 讀社團試算表①②（鎖外）。失敗就 throw，交易 A 回 unavailable */
export type LoadSheetReference = (who: SessionMember, ids: { vendorId: string; eventId: string }) => Promise<SheetReference>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const fail = (code: SendAttemptErrorCode): SendAttemptResult<never> => Object.freeze({ ok: false, code });

const SEND_LOG_STAGES = [
  "讀取 Session／草稿／社團試算表", "交易A（登記寄送）", "寄送作業（記錄結果）",
  "寄送作業（領取／開始呼叫 Gmail）", "交易B（寄出成功）", "④回寫（排程）",
  "④回寫（讀取待回寫工作）", "④回寫（領取工作／建立③）", "④回寫（記下開始寫入）", "④回寫（存結果）",
] as const;
const SEND_LOG_CATEGORIES = [
  "Error", "TypeError", "RangeError", "AbortError", "TimeoutError", "SheetsError", "DriveError",
  "ClubTokenError", "ClubConnectError", "DraftStoreError", "RecordConflictError",
] as const;
const SEND_LOG_CODES = [
  "23505", "23514", "23503", "40001", "40P01", "53300", "57P01",
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND",
  "invalid_input", "authorization", "request_failed", "invalid_response", "schema_mismatch",
  "not_connected", "revoked", "invalid_state", "decrypt_failed", "missing_scopes", "temporary_failure",
] as const;

// 輸出必須取自程式內的常數；不轉型、不截斷、不遮罩外部文字。
function knownSendLogValue(value: unknown, allowed: readonly string[]): string {
  return allowed.find((known) => known === value) ?? "unknown";
}

/** 只記固定階段、分類與代碼；原始例外及其 message／stack／constraint 等欄位一律不輸出。 */
export function logSendError(stage: string, error: unknown) {
  const field = (key: "name" | "code"): unknown => {
    try { return typeof error === "object" && error !== null ? Reflect.get(error, key) : undefined; }
    catch { return undefined; } // 異常 getter／Proxy 也不能改變原本錯誤處理流程。
  };
  console.error("mail-send: failure", {
    stage: knownSendLogValue(stage, SEND_LOG_STAGES),
    category: knownSendLogValue(field("name"), SEND_LOG_CATEGORIES),
    code: knownSendLogValue(field("code"), SEND_LOG_CODES),
  });
}

/**
 * 用 Better Auth 的 session id 重查：Session 沒過期、Email 已驗證、還在成員名單上。
 * sessionId 必須來自伺服器端 getSession()，不能從 request body 拿。
 */
export async function readSessionMember(db: Db, sessionId: string): Promise<SessionMember | null> {
  const found = await sql<{ id: string; email: string; verified: boolean; live: boolean }>`
    select u.id, lower(u.email) as email, u."emailVerified" as verified, s."expiresAt" > now() as live
    from "session" s join "user" u on u.id = s."userId"
    where s.id = ${sessionId}`.execute(db);
  const user = found.rows[0];
  if (!user || !user.live || !user.verified) return null;
  const member = await db.selectFrom("club_member").select(["club_id", "role"]).where("email", "=", user.email).executeTakeFirst();
  return member ? { userId: user.id, email: user.email, clubId: member.club_id, role: member.role } : null;
}

const PREFLIGHT_CODE: Partial<Record<MailSendPreflightReason, SendAttemptErrorCode>> = {
  guards: "guards", pre_send: "pre_send", quota_unconfirmed: "quota_unconfirmed", quota: "quota_full",
};

/** 資料庫擋下來的情況（兩個分頁同時按、核准剛好被改掉）對應成固定代碼 */
export function codeForDbError(error: unknown): SendAttemptErrorCode {
  const e = error as { code?: string; constraint?: string } | null;
  if (e?.code === "23505" && e.constraint === "mail_send_attempt_request_key") return "duplicate_request";
  if (e?.code === "23505" && e.constraint === "mail_send_attempt_one_open_or_sent") return "attempt_pending";
  if (e?.code === "23514" && e.constraint === "mail_send_attempt_approved") return "digest_mismatch";
  return "unavailable";
}

/** 交易內的部分；scripts/db-check-mail.ts 直接用它在一個會取消的交易裡測 */
export async function reserveInTransaction(
  trx: Transaction<Database>,
  input: { request: ReserveSendAttemptRequest; session: SendAttemptSession; reference: SheetReference },
): Promise<SendAttemptResult<MailSendAttempt>> {
  const { request, session, reference } = input;
  const now = (await sql<{ now: Date }>`select now() as now`.execute(trx)).rows[0].now;
  const nowIso = now.toISOString();
  const quotaDate = toTaipeiDate(nowIso);
  if (!quotaDate) return fail("unavailable");

  const who = await readSessionMember(trx, session.sessionId);
  if (!who) return fail("access_denied");

  // 鎖的順序：club → mail_draft → mail_send_attempt（新增）。同社團的交易 A 會在這裡排隊，額度才不會超過
  const club = await trx.selectFrom("club").select(["id", "members_can_send"]).where("id", "=", who.clubId).forUpdate().executeTakeFirst();
  if (!club) return fail("access_denied");
  const row = await trx
    .selectFrom("mail_draft")
    .select(["vendor_id", "activity_id", "current_revision", "approved_revision", "approved_digest"])
    .where("id", "=", request.draftId)
    .where("club_id", "=", club.id)
    .forUpdate()
    .executeTakeFirst();
  if (!row) return fail("not_found");
  if (reference.clubId !== club.id || reference.vendor?.id !== row.vendor_id || reference.event?.id !== row.activity_id) {
    console.error("mail-send: 社團試算表找不到這封信的廠商或活動", { vendorFound: Boolean(reference.vendor), eventFound: Boolean(reference.event) });
    return fail("unavailable");
  }

  const revision = await trx
    .selectFrom("mail_draft_revision")
    .select(["content", "digest"])
    .where("draft_id", "=", request.draftId)
    .where("revision", "=", row.current_revision)
    .executeTakeFirst();
  const draft = revision ? deserialize(revision, { draftId: request.draftId, clubId: club.id, revision: row.current_revision }) : null;
  if (!revision || !draft) return fail("digest_mismatch");

  const approvedIsCurrent = row.approved_revision === row.current_revision && row.approved_digest === revision.digest;
  const events = approvedIsCurrent
    ? await trx
      .selectFrom("mail_review_event")
      .select(["action", "actor", "created_at"])
      .where("draft_id", "=", request.draftId)
      .where("revision", "=", row.current_revision)
      .where("digest", "=", revision.digest)
      .orderBy("created_at", "asc")
      .orderBy("id", "asc")
      .execute()
    : [];
  const review = approvedIsCurrent
    ? approvedReviewFrom(draft, events.map((e): ReviewEventRow => ({ action: e.action, actor: e.actor, createdAt: e.created_at as Date })))
    : null;
  const version = (rev: number, sha256: string): ExpectedDraftVersion =>
    ({ clubId: club.id, draftId: request.draftId, draftRevision: String(rev), sha256 });
  const currentVersion = version(row.current_revision, revision.digest);
  const approvedVersion = row.approved_revision !== null && row.approved_digest !== null
    ? version(row.approved_revision, row.approved_digest) : null;

  const state = (await sql<{ used: number; request_seen: boolean; in_flight: boolean; already_sent: boolean }>`
    select
      (select count(*)::int from mail_send_attempt
        where club_id = ${club.id} and quota_date = ${quotaDate}::date and status in ('sending', 'unknown', 'sent')) as used,
      exists(select 1 from mail_send_attempt where club_id = ${club.id} and request_id = ${request.requestId}) as request_seen,
      exists(select 1 from mail_send_attempt where draft_id = ${request.draftId} and status in ('sending', 'unknown')) as in_flight,
      exists(select 1 from mail_send_attempt where draft_id = ${request.draftId} and status = 'sent') as already_sent`.execute(trx)).rows[0];

  // D-034：公關長一定能寄；組員要等公關長打開總開關
  const canSend = who.role === "pr_lead" || club.members_can_send;
  const actor: CurrentAttemptActor = { id: who.email, clubId: club.id, canSend, role: who.role, canReadAttempts: who.role === "pr_lead" || canSend };
  const quota = { source: "mail_send_attempt", clubId: club.id, date: quotaDate, used: state.used, complete: true } as const;
  const { vendor, preSend } = buildSendReference(reference, draft);

  // 在鎖裡用最新資料重跑完整 Preflight（D-033），再跑交易用的版本／額度／防重複檢查
  const preflight = checkMailSendPreflight({ source: "trusted_server", actor, draft, review, vendor, preSend, quota, now: nowIso });
  if (preflight.status !== "prechecked") {
    if (preflight.reason === "pre_send") {
      // 只印沒過的檢查代碼（例如 vendor.name_mismatch），不印 Email 或信件內容
      const codes = checkPreSend({ ...preSend, draft }).findings.filter((f) => f.status !== "pass").map((f) => f.code);
      console.error("mail-send: 寄前檢核沒過", codes.join(", "));
    }
    return fail(PREFLIGHT_CODE[preflight.reason] ?? "unavailable");
  }
  const checked = checkAttemptReservation(request, {
    source: "locked_transaction", actor, quota, now: nowIso,
    mail: { draft, review, currentVersion, approvedVersion, vendor, preSend },
    requestSeen: state.request_seen, draftInFlight: state.in_flight, draftAlreadySent: state.already_sent,
  });
  if (!checked.ok) return checked;

  const messageIdHeader = `<${randomUUID()}@sponsor-mate.vercel.app>`;
  const inserted = await trx
    .insertInto("mail_send_attempt")
    .values({
      club_id: club.id, draft_id: request.draftId, revision: row.current_revision, digest: revision.digest,
      message_id_header: messageIdHeader, requested_by: who.email, request_id: request.requestId, quota_date: quotaDate,
      vendor_revision: checked.value.binding.vendorRevision, reference_revision: checked.value.binding.referenceRevision,
    })
    .returning(["id", "started_at", "version", sql<string>`quota_date::text`.as("quota_date")])
    .executeTakeFirstOrThrow();
  if (inserted.quota_date !== checked.value.quotaDate) throw new Error("quota_date_mismatch");

  const createdAt = (inserted.started_at as Date).toISOString();
  return Object.freeze({ ok: true, value: Object.freeze({
    id: inserted.id, binding: checked.value.binding, requestId: request.requestId, status: "sending",
    createdAt, updatedAt: createdAt, quotaDate: inserted.quota_date, version: inserted.version,
    messageIdHeader, gmailMessageId: null, resolution: null,
  }) });
}

export async function reserveSendAttempt(
  runTransaction: RunTransaction,
  loadReference: LoadSheetReference,
  request: ReserveSendAttemptRequest,
  session: SendAttemptSession,
): Promise<SendAttemptResult<MailSendAttempt>> {
  if (!request || Object.keys(request).length !== 3 || ![request.requestId, request.draftId, request.expectedRevision].every(text) ||
    request.requestId.length > 100 || !text(session?.sessionId)) return fail("invalid_request");
  if (!UUID.test(request.draftId)) return fail("not_found");
  const clean = Object.freeze({ requestId: request.requestId, draftId: request.draftId, expectedRevision: request.expectedRevision });

  let reference: SheetReference;
  try {
    const found = await runTransaction(async (trx) => {
      const who = await readSessionMember(trx, session.sessionId);
      if (!who) return "access_denied" as const;
      const row = await trx.selectFrom("mail_draft").select(["vendor_id", "activity_id"])
        .where("id", "=", clean.draftId).where("club_id", "=", who.clubId).executeTakeFirst();
      return row ? { who, row } : "not_found" as const;
    });
    if (typeof found === "string") return fail(found);
    reference = await loadReference(found.who, { vendorId: found.row.vendor_id, eventId: found.row.activity_id });
  } catch (error) {
    logSendError("讀取 Session／草稿／社團試算表", error);
    return fail("unavailable");
  }

  try {
    return await runTransaction((trx) => reserveInTransaction(trx, { request: clean, session, reference }));
  } catch (error) {
    // commit 結果不明也走這裡：回失敗，呼叫端不能去寄 Gmail
    const code = codeForDbError(error);
    if (code === "unavailable") logSendError("交易A（登記寄送）", error);
    return fail(code);
  }
}
