// ④回寫的 Neon Store（蘇的 MailWritebackStore／MailWritebackKickoffStore；D-033 12/12 補充③④）。只能在伺服器端 import。
//
// 寄出成功（交易 B）時已經在 mail_writeback_job 留了一筆 pending 工作。這裡負責：
//   readCommittedOutbox：確認交易 B 真的 commit 了（sent＋工作都在），才讓 after() 排程
//   claim：先確保③有這家廠商×活動的一列（record.ts），再用 lease 領取工作，組出蘇的 SentMailSnapshot
//   beginAppend：真的寫④之前，不可逆地記下「已開始寫」與那一列的 SHA-256（之後只能核對，不能再寫）
//   finish：存結果（complete／pending／needs_review），放掉 lease
// 寄出的那一版留底參照（D-032 待定）：先用 Neon 不可變版本的位置當參照。

import { randomUUID } from "node:crypto";

import { sql, type Kysely, type Transaction } from "kysely";

import type { Database } from "../db/index.ts";
import { openClubSheet } from "../import/club-sheet.ts";
import { deserialize } from "../mail-drafts/compose.ts";
import type { SendAttemptExecution } from "../mail-send/attempts.ts";
import type {
  MailWritebackClaimResult, MailWritebackExecution, MailWritebackKickoffStore, MailWritebackOutcome, MailWritebackStore, SentMailSnapshot,
} from "../sheets/mail-writeback-contract.ts";
import { writebackPersistenceState } from "../sheets/mail-writeback-contract.ts";
import { loadAttemptRow, persistedDispatch, viewAttempt } from "./dispatch.ts";
import { ensureSentRecord } from "./record.ts";
import { logSendError, readSessionMember, type SessionMember } from "./reserve.ts";
import { approvedReviewFrom } from "./review.ts";

type Trx = Transaction<Database>;
const LEASE_SECONDS = 120;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const iso = (value: unknown) => (value as Date).toISOString();

async function loadJob(db: Kysely<Database> | Trx, attemptId: string, clubId: string, lock = false) {
  if (!UUID.test(attemptId)) return null;
  let q = db
    .selectFrom("mail_writeback_job as j")
    .innerJoin("mail_send_attempt as a", "a.id", "j.attempt_id")
    .select(["j.id", "j.club_id", "j.attempt_id", "j.mail_id", "j.spreadsheet_id", "j.status", "j.version", "j.claim_id", "j.append_started_at",
      "j.created_at", "j.updated_at", "a.status as attempt_status", "a.requested_by",
      sql<boolean>`j.lease_until is not null and j.lease_until > now()`.as("leased")])
    .where("j.attempt_id", "=", attemptId)
    .where("j.club_id", "=", clubId);
  if (lock) q = q.forUpdate("j");
  return q.executeTakeFirst();
}

const canTrigger = (who: SessionMember, requestedBy: string) => who.role === "pr_lead" || who.email === requestedBy;

export function createNeonWritebackStore(db: Kysely<Database>): MailWritebackStore & MailWritebackKickoffStore {
  return {
    async readCommittedOutbox(request, session) {
      try {
        const who = await readSessionMember(db, session.sessionId);
        if (!who) return { status: "blocked", code: "access_denied" };
        const job = await loadJob(db, request.attemptId, who.clubId);
        if (!job || job.attempt_status !== "sent") return { status: "blocked", code: "invalid_sent" };
        if (!canTrigger(who, job.requested_by)) return { status: "blocked", code: "access_denied" };
        if (job.status === "complete") return { status: "complete" };
        if (!job.spreadsheet_id) return { status: "blocked", code: "binding_conflict" };
        return { status: "ready", job: {
          source: "committed_sent_outbox", status: job.status, attemptId: job.attempt_id, jobId: job.id,
          clubId: job.club_id, mailId: job.mail_id, spreadsheetId: job.spreadsheet_id,
        } };
      } catch (error) {
        logSendError("④回寫（讀取待回寫工作）", error);
        return { status: "blocked", code: "unavailable" };
      }
    },

    async claim(request, session): Promise<MailWritebackClaimResult> {
      try {
        const who = await readSessionMember(db, session.sessionId);
        if (!who) return { status: "blocked", code: "access_denied" };
        const job = await loadJob(db, request.attemptId, who.clubId);
        if (!job || job.attempt_status !== "sent") return { status: "blocked", code: "invalid_sent" };
        if (!canTrigger(who, job.requested_by)) return { status: "blocked", code: "access_denied" };
        if (job.status === "complete") return { status: "complete" };
        if (job.status === "needs_review") return { status: "blocked", code: "row_conflict" };
        if (job.leased) return { status: "blocked", code: "busy" };
        if (!job.spreadsheet_id) return { status: "blocked", code: "binding_conflict" };

        // 寄出的那一封（不可變版本）＋核准事件＋寄送證據
        const attemptRow = await loadAttemptRow(db, request.attemptId, who.clubId);
        if (!attemptRow || attemptRow.status !== "sent" || !attemptRow.gmail_message_id || !attemptRow.execution_id ||
          attemptRow.execution_version === null || !attemptRow.finished_at) return { status: "blocked", code: "invalid_sent" };
        const revision = await db.selectFrom("mail_draft_revision").select(["content", "digest"])
          .where("draft_id", "=", attemptRow.draft_id).where("revision", "=", attemptRow.revision).executeTakeFirst();
        const draft = revision && revision.digest === attemptRow.digest
          ? deserialize(revision, { draftId: attemptRow.draft_id, clubId: who.clubId, revision: attemptRow.revision }) : null;
        if (!draft) return { status: "blocked", code: "invalid_sent" };
        const events = await db.selectFrom("mail_review_event").select(["action", "actor", "created_at"])
          .where("draft_id", "=", attemptRow.draft_id).where("revision", "=", attemptRow.revision).where("digest", "=", attemptRow.digest)
          .where("action", "in", ["submit", "approve", "reject"])
          .orderBy("created_at", "asc").orderBy("id", "asc").execute();
        const review = approvedReviewFrom(draft, events.map((e) => ({ action: e.action, actor: e.actor, createdAt: e.created_at as Date })));
        if (!review) return { status: "blocked", code: "invalid_sent" };

        // 先確保③有這一列（Worker 會核對），拿到往來ID
        const sheet = await openClubSheet({ id: who.userId, email: who.email, name: "", role: who.role, clubId: who.clubId });
        if (sheet.status !== "ok" || sheet.spreadsheetId !== job.spreadsheet_id) return { status: "blocked", code: "binding_conflict" };
        const sentAt = iso(attemptRow.finished_at);
        const recordId = await ensureSentRecord(sheet.client, {
          vendorId: draft.vendor.id!, vendorName: draft.vendor.name ?? "", eventId: draft.event.id!, eventName: draft.event.name ?? "",
          sentAt, actor: who.email, now: new Date().toISOString(),
        });

        // 領取：lease 兩分鐘；曾經開始寫過④的只能核對
        const claimed = await db.transaction().execute(async (trx) => {
          const locked = await loadJob(trx, request.attemptId, who.clubId, true);
          if (!locked || locked.status === "complete" || locked.leased || locked.version !== job.version) return null;
          const claimId = randomUUID();
          await trx.updateTable("mail_writeback_job")
            .set({ claim_id: claimId, lease_until: sql`now() + ${`${LEASE_SECONDS} seconds`}::interval`, version: locked.version + 1, updated_at: sql`now()` })
            .where("id", "=", locked.id).where("version", "=", locked.version).execute();
          return { claimId, version: locked.version + 1, appendStarted: locked.append_started_at !== null };
        });
        if (!claimed) return { status: "blocked", code: "busy" };

        const attempt = viewAttempt(attemptRow);
        const execution = Object.freeze({ attemptId: attempt.id, clubId: who.clubId, executionId: attemptRow.execution_id, version: attemptRow.execution_version }) as SendAttemptExecution;
        const snapshot: SentMailSnapshot = {
          source: "persisted_sent", attempt, execution, dispatch: persistedDispatch(attemptRow)!,
          evidence: { kind: "gmail_sent", gmailMessageId: attemptRow.gmail_message_id },
          sentAt, mailId: job.mail_id, draft, review,
          relation: { clubId: who.clubId, recordId, vendorId: draft.vendor.id!, eventId: draft.event.id! },
          contentVersion: {
            clubId: who.clubId, draftId: draft.id, draftRevision: draft.revision, sha256: attemptRow.digest,
            reference: `neon:mail_draft_revision/${draft.id}/${draft.revision}`,
          },
          attachmentVersions: draft.attachments.map((a) => ({
            clubId: who.clubId, draftId: draft.id, draftRevision: draft.revision, fileRef: a.fileRef ?? "", version: a.version ?? "",
            fileName: a.metadata?.fileName ?? "", contentType: a.metadata?.contentType ?? "", byteLength: a.metadata?.byteLength ?? 0, sha256: a.metadata?.sha256 ?? "",
          })),
          kind: "首次邀約",
          summary: draft.body.replace(/\s+/gu, " ").slice(0, 80),
          createdBy: attemptRow.requested_by, createdAt: sentAt, updatedBy: attemptRow.requested_by, updatedAt: sentAt,
        };
        const execution2: MailWritebackExecution = {
          jobId: job.id, attemptId: job.attempt_id, clubId: job.club_id, mailId: job.mail_id, spreadsheetId: job.spreadsheet_id,
          claimId: claimed.claimId, version: claimed.version,
        };
        return { status: "claimed", value: {
          execution: execution2, action: claimed.appendStarted ? "reconcile_only" : "append_once", snapshot,
          sheet: { clubId: job.club_id, spreadsheetId: job.spreadsheet_id },
        } };
      } catch (error) {
        logSendError("④回寫（領取工作／建立③）", error);
        return { status: "blocked", code: "unavailable" };
      }
    },

    async beginAppend(execution, rowSha256) {
      if (!/^[0-9a-f]{64}$/.test(rowSha256)) return false;
      try {
        const done = await db.updateTable("mail_writeback_job")
          .set({ append_started_at: sql`now()`, row_sha256: rowSha256, version: execution.version + 1, updated_at: sql`now()` })
          .where("id", "=", execution.jobId).where("club_id", "=", execution.clubId).where("claim_id", "=", execution.claimId)
          .where("version", "=", execution.version).where("append_started_at", "is", null)
          .executeTakeFirst();
        return Number(done.numUpdatedRows) === 1;
      } catch (error) {
        logSendError("④回寫（記下開始寫入）", error);
        return false;
      }
    },

    async finish(execution, outcome: MailWritebackOutcome) {
      try {
        const status = writebackPersistenceState(outcome);
        return await db.transaction().execute(async (trx) => {
          const job = await trx.selectFrom("mail_writeback_job").select(["version", "claim_id"])
            .where("id", "=", execution.jobId).where("club_id", "=", execution.clubId).forUpdate().executeTakeFirst();
          // 只接受同一次領取（beginAppend 會讓 version 多 +1）
          if (!job || job.claim_id !== execution.claimId || (job.version !== execution.version && job.version !== execution.version + 1)) return false;
          const done = await trx.updateTable("mail_writeback_job")
            .set({ status, last_code: outcome.code ?? null, claim_id: null, lease_until: null, version: job.version + 1, updated_at: sql`now()` })
            .where("id", "=", execution.jobId).where("version", "=", job.version).executeTakeFirst();
          if (status !== "complete") console.error("mail-send: ④回寫沒有完成", status, outcome.code ?? "");
          return Number(done.numUpdatedRows) === 1;
        });
      } catch (error) {
        logSendError("④回寫（存結果）", error);
        return false;
      }
    },
  };
}
