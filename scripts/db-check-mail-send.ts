// 寄送作業（009）與交易 A 的資料庫檢查（由 scripts/db-check.ts 執行）。全部用虛構資料，跑完整個取消。
// 交易 A 呼叫 reserveInTransaction，傳入假的試算表資料，不連 Google。

import { randomUUID } from "node:crypto";

import { sql, type Transaction } from "kysely";

import type { Database } from "../lib/db/index.ts";
import { buildReviewDraft, serialize } from "../lib/mail-drafts/compose.ts";
import type { SendAttemptResult, MailSendAttempt } from "../lib/mail-send/attempts.ts";
import type { SheetReference } from "../lib/mail-send-store/reference.ts";
import { reserveInTransaction } from "../lib/mail-send-store/reserve.ts";
import { createNeonMailSendStore, mailIdFor } from "../lib/mail-send-store/dispatch.ts";
import { createRegisteredGmailAdapter } from "../lib/mail-send/gmail-adapter.ts";
import type { Case } from "./db-check-mail.ts";
import { CheckFailed } from "./db-check-provisioning.ts";

type Trx = Transaction<Database>;
const CHECK = "23514";
const UNIQUE = "23505";

interface Seed { clubId: string; draftId: string; digest: string; sessionId: string; email: string; reference: SheetReference }

/** 一位公關長（含 Session）＋一封已核准、能通過寄前檢核的草稿 */
async function seed(t: Trx, clubId: string, options: { role?: "pr_lead" | "member"; approved?: boolean; expired?: boolean; proposal?: boolean } = {}): Promise<Seed> {
  const userId = `check-send-${randomUUID()}`;
  const email = `${userId}@example.com`;
  await sql`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${userId}, 'check', ${email}, true, now(), now())`.execute(t);
  const sessionId = randomUUID();
  await sql`insert into "session" (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
    values (${sessionId}, now() + ${options.expired ? "-1 hour" : "1 hour"}::interval, ${randomUUID()}, now(), now(), ${userId})`.execute(t);
  await t.insertInto("club_member").values({ club_id: clubId, email, role: options.role ?? "pr_lead" }).execute();

  // 草稿和第一版互相參照；上一次 seed 結尾設成 immediate 後會一直維持到交易結束，所以每次先設回 deferred
  await sql`set constraints mail_draft_current_revision_fkey deferred`.execute(t);
  const draftId = randomUUID();
  const vendor = { id: `V-${draftId.slice(0, 4)}`, name: "檢查廠商", email: "vendor@example.com" };
  const event = { id: "E-0001", name: "檢查活動", date: "2026-12-31" };
  const { content, digest } = serialize(buildReviewDraft({
    draftId, clubId, revision: 1, vendor, event, proposal: options.proposal === false ? null : { fileId: "check-file", version: "v1" },
    subject: "檢查用主旨", body: "檢查用內文",
  }));
  await t.insertInto("mail_draft").values({ id: draftId, club_id: clubId, vendor_id: vendor.id, activity_id: event.id, current_revision: 1, created_by: email }).execute();
  await t.insertInto("mail_draft_revision").values({ draft_id: draftId, club_id: clubId, revision: 1, content, digest, created_by: email }).execute();
  await sql`set constraints all immediate`.execute(t);
  if (options.approved ?? true) {
    await t.insertInto("mail_review_event").values({ draft_id: draftId, revision: 1, digest, action: "approve", actor: email }).execute();
    await t.updateTable("mail_draft").set({ approved_revision: 1, approved_digest: digest }).where("id", "=", draftId).execute();
  }
  const reference: SheetReference = {
    clubId,
    vendor: { ...vendor, stopContact: false },
    event: { ...event, status: "招商中", proposalVersion: "v1", proposalFileId: options.proposal === false ? null : "check-file" },
  };
  return { clubId, draftId, digest, sessionId, email, reference };
}

const reserve = (t: Trx, s: Seed, requestId: string = randomUUID(), over: Partial<{ expectedRevision: string; reference: SheetReference }> = {}) =>
  reserveInTransaction(t, {
    request: { requestId, draftId: s.draftId, expectedRevision: over.expectedRevision ?? "1" },
    session: { sessionId: s.sessionId },
    reference: over.reference ?? s.reference,
  });

function expectOk(result: SendAttemptResult<MailSendAttempt>): MailSendAttempt {
  if (!result.ok) throw new CheckFailed(`交易 A 沒有通過（${result.code}）`);
  return result.value;
}
function expectCode(result: SendAttemptResult<unknown>, code: string) {
  if (result.ok) throw new CheckFailed(`應該回 ${code}，卻登記成功`);
  if (result.code !== code) throw new CheckFailed(`應該回 ${code}，得到 ${result.code}`);
}

/** 用一封已核准的草稿直接插一列寄送作業（測 009 的資料庫規則用） */
async function rawAttempt(t: Trx, s: Seed, values: Record<string, unknown> = {}) {
  return (await t.insertInto("mail_send_attempt").values({
    club_id: s.clubId, draft_id: s.draftId, revision: 1, digest: s.digest,
    message_id_header: `<${randomUUID()}@example.com>`, requested_by: s.email, ...values,
  }).returning("id").executeTakeFirstOrThrow()).id;
}

/** 用同一個檢查交易跑正式的 Neon Store，搭配蘇的 Gmail Adapter 與假的 Gmail 回應 */
function pipeline(t: Trx, s: Seed, gmail: () => Promise<Response> = async () => Response.json({ id: `gmail${randomUUID().slice(0, 8)}` })) {
  const store = createNeonMailSendStore({ db: t as never, loadReference: async () => s.reference, runTransaction: (fn) => fn(t) });
  let gmailCalls = 0;
  const adapter = createRegisteredGmailAdapter({
    store,
    getAccessToken: async () => "check-access-token",
    senderSource: { loadSender: async (clubId) => ({ clubId, email: "club@example.com" }) },
    attachments: { loadVersion: async () => { throw new Error("檢查用草稿沒有附件"); } },
    fetcher: (async () => { gmailCalls++; return gmail(); }) as typeof fetch,
  });
  const session = { sessionId: s.sessionId };
  const send = async () => {
    const attempt = expectOk(await store.reserveSendAttempt({ requestId: randomUUID(), draftId: s.draftId, expectedRevision: "1" }, session));
    return { attempt, result: await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, session) };
  };
  return { store, adapter, session, send, calls: () => gmailCalls };
}

const jobsOf = (t: Trx, attemptId: string) =>
  t.selectFrom("mail_writeback_job").select(["mail_id", "status", "spreadsheet_id"]).where("attempt_id", "=", attemptId).execute();
const statusOf = async (t: Trx, attemptId: string) =>
  (await t.selectFrom("mail_send_attempt").select(["status", "gmail_message_id", "http_started_at"]).where("id", "=", attemptId).executeTakeFirstOrThrow());

export const MAIL_SEND_CASES: Case[] = [
  // ── 009 的資料庫規則 ──
  {
    name: "寄送009｜拒絕：同社團同一個 requestId 登記兩次",
    expect: { reject: UNIQUE, constraint: "mail_send_attempt_request_key" },
    run: async (t, c) => {
      const a = await seed(t, c), b = await seed(t, c);
      await rawAttempt(t, a, { request_id: "same-request" });
      await rawAttempt(t, b, { request_id: "same-request" });
    },
  },
  {
    name: "寄送009｜拒絕：修改時版本沒有 +1",
    expect: { reject: CHECK, constraint: "mail_send_attempt_version_step" },
    run: async (t, c) => {
      const id = await rawAttempt(t, await seed(t, c));
      await t.updateTable("mail_send_attempt").set({ status: "unknown" }).where("id", "=", id).execute();
    },
  },
  {
    name: "寄送009｜拒絕：已被領取的作業再被領一次",
    expect: { reject: CHECK, constraint: "mail_send_attempt_take_once" },
    run: async (t, c) => {
      const id = await rawAttempt(t, await seed(t, c));
      const take = () => t.updateTable("mail_send_attempt")
        .set({ version: sql`version + 1`, execution_id: randomUUID(), execution_version: 2, dispatch_taken_at: new Date() })
        .where("id", "=", id).execute();
      await take();
      await take();
    },
  },
  {
    name: "寄送009｜拒絕：還沒領取就標記開始呼叫 Gmail",
    expect: { reject: CHECK, constraint: "mail_send_attempt_http_after_take" },
    run: async (t, c) => {
      const id = await rawAttempt(t, await seed(t, c));
      await t.updateTable("mail_send_attempt").set({ version: sql`version + 1`, http_started_at: new Date() }).where("id", "=", id).execute();
    },
  },
  {
    name: "寄送009｜拒絕：登記後改額度日期",
    expect: { reject: CHECK, constraint: "mail_send_attempt_identity_fixed" },
    run: async (t, c) => {
      const id = await rawAttempt(t, await seed(t, c));
      await t.updateTable("mail_send_attempt").set({ version: sql`version + 1`, quota_date: sql`quota_date - 1` as never }).where("id", "=", id).execute();
    },
  },

  // ── 交易 A ──
  {
    name: "交易A｜已核准的信：登記成 sending，額度日期是台灣今天",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c);
      const attempt = expectOk(await reserve(t, s, "req-ok"));
      const row = await t.selectFrom("mail_send_attempt")
        .select(["status", "request_id", "version", "revision", sql<string>`quota_date::text`.as("quota_date"),
          sql<string>`(now() at time zone 'Asia/Taipei')::date::text`.as("today")])
        .where("id", "=", attempt.id).executeTakeFirstOrThrow();
      if (row.status !== "sending" || row.request_id !== "req-ok" || row.version !== 1 || row.revision !== 1) throw new CheckFailed("存進去的資料不對");
      if (row.quota_date !== row.today || attempt.quotaDate !== row.today) throw new CheckFailed("額度日期不是台灣今天");
      if (attempt.binding.sha256 !== s.digest) throw new CheckFailed("binding 的指紋不是核准的版本");
    },
  },
  {
    name: "交易A｜同一個 requestId 再按一次 → duplicate_request，只有一列",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c);
      expectOk(await reserve(t, s, "req-dup"));
      expectCode(await reserve(t, s, "req-dup"), "duplicate_request");
      const n = await t.selectFrom("mail_send_attempt").select(sql<number>`count(*)::int`.as("n")).where("draft_id", "=", s.draftId).executeTakeFirstOrThrow();
      if (n.n !== 1) throw new CheckFailed(`應該只有 1 列，有 ${n.n} 列`);
    },
  },
  {
    name: "交易A｜同一封信已在寄送中，換個 requestId 再按 → attempt_pending",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c);
      expectOk(await reserve(t, s));
      expectCode(await reserve(t, s), "attempt_pending");
    },
  },
  {
    name: "交易A｜同一封信結果不明（unknown）→ 擋同一封，但同社團另一封照樣能寄（12/12 補充）",
    expect: "accept",
    run: async (t, c) => {
      const a = await seed(t, c), b = await seed(t, c);
      const first = expectOk(await reserve(t, a));
      await t.updateTable("mail_send_attempt").set({ version: sql`version + 1`, status: "unknown" }).where("id", "=", first.id).execute();
      expectCode(await reserve(t, a), "attempt_pending");
      expectOk(await reserve(t, b));
    },
  },
  {
    name: "交易A｜今天已占 30 封（含 unknown）→ quota_full",
    expect: "accept",
    run: async (t, c) => {
      for (let i = 0; i < 29; i++) await rawAttempt(t, await seed(t, c), { status: "sending" });
      await rawAttempt(t, await seed(t, c), { status: "sending" }).then((id) =>
        t.updateTable("mail_send_attempt").set({ version: sql`version + 1`, status: "unknown" }).where("id", "=", id).execute());
      expectCode(await reserve(t, await seed(t, c)), "quota_full");
    },
  },
  {
    name: "交易A｜沒有核准 → guards；版本不是目前版本 → version_conflict",
    expect: "accept",
    run: async (t, c) => {
      expectCode(await reserve(t, await seed(t, c, { approved: false })), "guards");
      expectCode(await reserve(t, await seed(t, c), randomUUID(), { expectedRevision: "2" }), "version_conflict");
    },
  },
  {
    name: "交易A｜①改成停止聯絡 → guards；①的 Email 被改 → pre_send",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c);
      expectCode(await reserve(t, s, randomUUID(), { reference: { ...s.reference, vendor: { ...s.reference.vendor!, stopContact: true } } }), "guards");
      expectCode(await reserve(t, s, randomUUID(), { reference: { ...s.reference, vendor: { ...s.reference.vendor!, email: "other@example.com" } } }), "pre_send");
    },
  },
  {
    name: "交易A｜Session 過期 → access_denied；組員在總開關關閉時 → guards",
    expect: "accept",
    run: async (t, c) => {
      expectCode(await reserve(t, await seed(t, c, { expired: true })), "access_denied");
      await t.updateTable("club").set({ members_can_send: false }).where("id", "=", c).execute();
      expectCode(await reserve(t, await seed(t, c, { role: "member" })), "guards");
    },
  },
  // ── 第二段：領取 → 開始呼叫 Gmail → 交易 B（sent＋Outbox）／結果不明 ──
  {
    name: "寄送全程｜Gmail 回成功 → sent、存 Gmail ID、Outbox 新增一筆 pending，Gmail 只呼叫一次",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const p = pipeline(t, s);
      const { attempt, result } = await p.send();
      if (!result.ok || result.value.status !== "sent") throw new CheckFailed(`沒有寄出（${result.ok ? result.value.status : result.code}）`);
      const row = await statusOf(t, attempt.id);
      if (row.status !== "sent" || !row.gmail_message_id || !row.http_started_at) throw new CheckFailed("sent 的資料不完整");
      const jobs = await jobsOf(t, attempt.id);
      if (jobs.length !== 1 || jobs[0].status !== "pending" || jobs[0].mail_id !== mailIdFor(attempt.id)) throw new CheckFailed("Outbox 不對");
      if (p.calls() !== 1) throw new CheckFailed(`Gmail 呼叫了 ${p.calls()} 次`);
    },
  },
  {
    name: "寄送全程｜Gmail 回 503 → unknown、沒有 Outbox、同一封不能再登記",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const p = pipeline(t, s, async () => new Response("", { status: 503 }));
      const { attempt } = await p.send();
      if ((await statusOf(t, attempt.id)).status !== "unknown") throw new CheckFailed("應該是 unknown");
      if ((await jobsOf(t, attempt.id)).length !== 0) throw new CheckFailed("不應該有 Outbox");
      expectCode(await p.store.reserveSendAttempt({ requestId: randomUUID(), draftId: s.draftId, expectedRevision: "1" }, p.session), "attempt_pending");
    },
  },
  {
    name: "寄送全程｜同一個作業按第二次寄出 → 不會再呼叫 Gmail",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const p = pipeline(t, s);
      const { attempt } = await p.send();
      const again = await p.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, p.session);
      if (again.ok) throw new CheckFailed("第二次不應該成功");
      if (p.calls() !== 1) throw new CheckFailed(`Gmail 呼叫了 ${p.calls()} 次`);
    },
  },
  {
    name: "寄送全程｜遲到的成功：已轉 unknown 後收到同一次的 Gmail ID → sent＋Outbox；重放不會多一筆",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const { store, session } = pipeline(t, s);
      const attempt = expectOk(await store.reserveSendAttempt({ requestId: randomUUID(), draftId: s.draftId, expectedRevision: "1" }, session));
      const taken = await store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session);
      if (!taken.ok) throw new CheckFailed(`領取失敗（${taken.code}）`);
      if (!(await store.beginGmailHttp(taken.value.execution, session)).ok) throw new CheckFailed("beginGmailHttp 失敗");
      expectOk(await store.markSendUnknown(taken.value.execution, "timeout"));
      const evidence = { kind: "gmail_sent" as const, gmailMessageId: "gmailLate1" };
      expectOk(await store.markSendSent(taken.value.execution, evidence));
      expectOk(await store.markSendSent(taken.value.execution, evidence));
      if ((await statusOf(t, attempt.id)).status !== "sent") throw new CheckFailed("應該是 sent");
      if ((await jobsOf(t, attempt.id)).length !== 1) throw new CheckFailed("Outbox 應該剛好一筆");
    },
  },
  {
    name: "寄送全程｜公關長已確認「沒寄出」後才收到成功 → 不覆寫，留一筆衝突事件",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const { store, session } = pipeline(t, s);
      const attempt = expectOk(await store.reserveSendAttempt({ requestId: randomUUID(), draftId: s.draftId, expectedRevision: "1" }, session));
      const taken = await store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session);
      if (!taken.ok) throw new CheckFailed(`領取失敗（${taken.code}）`);
      await store.beginGmailHttp(taken.value.execution, session);
      expectOk(await store.markSendUnknown(taken.value.execution, "timeout"));
      await t.updateTable("mail_send_attempt").set({
        version: sql`version + 1`, status: "failed", finished_at: new Date(), resolution: "confirmed_not_sent", resolved_by: s.email, resolved_at: new Date(),
      }).where("id", "=", attempt.id).execute();
      expectCode(await store.markSendSent(taken.value.execution, { kind: "gmail_sent", gmailMessageId: "gmailLate2" }), "resolution_conflict");
      if ((await statusOf(t, attempt.id)).status !== "failed") throw new CheckFailed("人工結論被覆寫了");
      const conflicts = await t.selectFrom("mail_send_conflict").select("code").where("attempt_id", "=", attempt.id).execute();
      if (conflicts.length !== 1) throw new CheckFailed("沒有留衝突事件");
      if ((await jobsOf(t, attempt.id)).length !== 0) throw new CheckFailed("不應該有 Outbox");
    },
  },
  {
    name: "寄送全程｜領取後草稿被改（核准清掉）→ 還沒呼叫 Gmail，轉 failed、Gmail 零呼叫",
    expect: "accept",
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const { store, session } = pipeline(t, s);
      const attempt = expectOk(await store.reserveSendAttempt({ requestId: randomUUID(), draftId: s.draftId, expectedRevision: "1" }, session));
      const taken = await store.takeSendAttemptForDispatch({ attemptId: attempt.id }, session);
      if (!taken.ok) throw new CheckFailed(`領取失敗（${taken.code}）`);
      await t.updateTable("mail_draft").set({ approved_revision: null, approved_digest: null }).where("id", "=", s.draftId).execute();
      expectCode(await store.beginGmailHttp(taken.value.execution, session), "version_conflict");
      if ((await statusOf(t, attempt.id)).status !== "failed") throw new CheckFailed("應該是 failed");
    },
  },
  {
    name: "寄送010｜拒絕：Outbox 開始寫④之後又清掉記號",
    expect: { reject: CHECK, constraint: "mail_writeback_job_append_once" },
    run: async (t, c) => {
      const s = await seed(t, c, { proposal: false });
      const { attempt } = await pipeline(t, s).send();
      const set = (values: Record<string, unknown>) => t.updateTable("mail_writeback_job")
        .set({ version: sql`version + 1`, ...values } as never).where("attempt_id", "=", attempt.id).execute();
      await set({ append_started_at: new Date(), row_sha256: "a".repeat(64) });
      await set({ append_started_at: null, row_sha256: null });
    },
  },
  {
    name: "交易A｜草稿屬於別的社團 → not_found",
    expect: "accept",
    run: async (t, c) => {
      const other = (await t.insertInto("club").values({ name: "檢查用社團（寄送B）" }).returning("id").executeTakeFirstOrThrow()).id;
      const mine = await seed(t, c), theirs = await seed(t, other);
      expectCode(await reserveInTransaction(t, {
        request: { requestId: randomUUID(), draftId: theirs.draftId, expectedRevision: "1" },
        session: { sessionId: mine.sessionId }, reference: mine.reference,
      }), "not_found");
    },
  },
];
