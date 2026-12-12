// 寄信四張表的資料庫規則檢查（由 scripts/db-check.ts 執行）。全部用虛構資料，跑完整個取消。

import { randomUUID } from "node:crypto";

import { sql, type Insertable, type Transaction, type Updateable } from "kysely";

import type { Database } from "../lib/db/index.ts";
import type { ReviewDraft } from "../lib/mail-review/types.ts";
import { serializeDraftVersion, verifyDraftVersion } from "../lib/mail-storage/version-envelope.ts";

/** 預期被拒絕時，連是哪一條規則擋的都要對，避免被別條規則擋下卻當成通過 */
export type Reject = { reject: string; constraint?: string };
export interface Case {
  name: string;
  expect: "accept" | Reject;
  run: (trx: Transaction<Database>, clubId: string) => Promise<unknown>;
}

type Trx = Transaction<Database>;
type Draft = { id: string; clubId: string; digest: string };

const CHECK = "23514";
const UNIQUE = "23505";
const FOREIGN_KEY = "23503";
const RESTRICT = "23001";
const USER = "check-user";
const check = (constraint: string): Reject => ({ reject: CHECK, constraint });
const unique = (constraint: string): Reject => ({ reject: UNIQUE, constraint });
const foreignKey = (constraint: string): Reject => ({ reject: FOREIGN_KEY, constraint });

function envelope(clubId: string, id: string, revision: number, body = "檢查用內文") {
  const draft: ReviewDraft = {
    id, clubId, revision: String(revision),
    to: ["vendor@example.com"], cc: [], bcc: [], subject: "檢查用主旨", body,
    contactId: null, vendor: { id: "V-0001", name: "檢查廠商" },
    event: { id: "E-0001", name: "檢查活動", date: "2026-12-31", fields: { "10": "a", "2": null } },
    attachments: [], links: [],
  };
  const result = serializeDraftVersion(draft);
  if (!result.ok) throw new Error(result.code);
  return { content: Buffer.from(result.value.bytes).toString("utf8"), digest: result.value.sha256 };
}

const checkDeferred = (t: Trx) => sql`set constraints all immediate`.execute(t);

const insertDraft = (t: Trx, clubId: string, id: string, values: Partial<Insertable<Database["mail_draft"]>> = {}) =>
  t
    .insertInto("mail_draft")
    .values({ id, club_id: clubId, vendor_id: "V-0001", activity_id: "E-0001", current_revision: 1, created_by: USER, ...values })
    .execute();

async function insertRevision(
  t: Trx, clubId: string, id: string, revision: number,
  values: Partial<Insertable<Database["mail_draft_revision"]>> = {},
) {
  const { content, digest } = envelope(clubId, id, revision);
  await t
    .insertInto("mail_draft_revision")
    .values({ draft_id: id, club_id: clubId, revision, content, digest, created_by: USER, ...values })
    .execute();
  return digest;
}

async function newDraft(t: Trx, clubId: string): Promise<Draft> {
  const id = randomUUID();
  await insertDraft(t, clubId, id);
  const digest = await insertRevision(t, clubId, id, 1);
  return { id, clubId, digest };
}

const updateDraft = (t: Trx, id: string, values: Updateable<Database["mail_draft"]>) =>
  t.updateTable("mail_draft").set(values).where("id", "=", id).execute();

async function approvedDraft(t: Trx, clubId: string): Promise<Draft> {
  const d = await newDraft(t, clubId);
  await updateDraft(t, d.id, { approved_revision: 1, approved_digest: d.digest });
  return d;
}

const insertEvent = (t: Trx, d: Draft, values: Partial<Insertable<Database["mail_review_event"]>> = {}) =>
  t
    .insertInto("mail_review_event")
    .values({ draft_id: d.id, revision: 1, digest: d.digest, action: "approve", actor: USER, ...values })
    .execute();

async function insertAttempt(t: Trx, d: Draft, values: Partial<Insertable<Database["mail_send_attempt"]>> = {}) {
  const row = await t
    .insertInto("mail_send_attempt")
    .values({
      club_id: d.clubId, draft_id: d.id, revision: 1, digest: d.digest,
      message_id_header: `<${randomUUID()}@example.com>`, requested_by: USER, ...values,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

// 009 起每次修改都要把 version +1（trigger 強制）；values 自己帶 version 時以 values 為準
const updateAttempt = (t: Trx, id: string, values: Updateable<Database["mail_send_attempt"]>) =>
  t.updateTable("mail_send_attempt").set({ version: sql`version + 1`, ...values }).where("id", "=", id).execute();

const sentValues = () => ({ status: "sent" as const, gmail_message_id: `gmail-${randomUUID()}`, finished_at: new Date() });
const failedValues = () => ({ status: "failed" as const, error_code: "gmail_rejected", finished_at: new Date() });

const otherClub = async (t: Trx) =>
  (await t.insertInto("club").values({ name: "檢查用社團（寄信）" }).returning("id").executeTakeFirstOrThrow()).id;

/** 拒絕：一封已核准的信登記寄送時帶這些值 */
const rejectAttempt = (name: string, expect: Reject, values: Partial<Insertable<Database["mail_send_attempt"]>>): Case => ({
  name: `寄送｜拒絕：${name}`,
  expect,
  run: async (t, c) => insertAttempt(t, await approvedDraft(t, c), values),
});
/** 一封寄送中的信改成這些值 */
const changeAttempt = (
  name: string, expect: Case["expect"], values: () => Updateable<Database["mail_send_attempt"]>,
): Case => ({
  name: `寄送｜${expect === "accept" ? "" : "拒絕："}${name}`,
  expect,
  run: async (t, c) => updateAttempt(t, await insertAttempt(t, await approvedDraft(t, c)), values()),
});
const secondAttempt = (name: string, expect: Case["expect"], first: () => Updateable<Database["mail_send_attempt"]>): Case => ({
  name: `寄送｜${name}`,
  expect,
  run: async (t, c) => {
    const d = await approvedDraft(t, c);
    const id = await insertAttempt(t, d);
    const values = first();
    if (Object.keys(values).length > 0) await updateAttempt(t, id, values);
    await insertAttempt(t, d);
  },
});

export const MAIL_CASES: Case[] = [
  // ── mail_draft ──
  {
    name: "草稿｜先建草稿、再建第一版，可以",
    expect: "accept",
    run: async (t, c) => {
      await newDraft(t, c);
      await checkDeferred(t);
    },
  },
  {
    name: "草稿｜存新版本：清掉核准、新增版本和失效事件，可以",
    expect: "accept",
    run: async (t, c) => {
      const d = await approvedDraft(t, c);
      await updateDraft(t, d.id, { current_revision: 2, approved_revision: null, approved_digest: null });
      await insertRevision(t, c, d.id, 2);
      await insertEvent(t, d, { action: "invalidate", actor: null });
      await checkDeferred(t);
    },
  },
  {
    name: "草稿｜拒絕：版本小於 1",
    expect: check("mail_draft_current_revision_positive"),
    run: (t, c) => insertDraft(t, c, randomUUID(), { current_revision: 0 }),
  },
  {
    name: "草稿｜拒絕：目前版本沒有內容（交易結束時）",
    expect: foreignKey("mail_draft_current_revision_fkey"),
    run: async (t, c) => {
      await insertDraft(t, c, randomUUID());
      await checkDeferred(t);
    },
  },
  {
    name: "草稿｜拒絕：只有核准版本、沒有指紋",
    expect: check("mail_draft_approval_complete"),
    run: async (t, c) => updateDraft(t, (await newDraft(t, c)).id, { approved_revision: 1 }),
  },
  {
    name: "草稿｜拒絕：只有核准指紋、沒有版本",
    expect: check("mail_draft_approval_complete"),
    run: async (t, c) => {
      const d = await newDraft(t, c);
      await updateDraft(t, d.id, { approved_digest: d.digest });
    },
  },
  {
    name: "草稿｜拒絕：改了信卻保留舊核准",
    expect: check("mail_draft_approval_is_current"),
    run: async (t, c) => updateDraft(t, (await approvedDraft(t, c)).id, { current_revision: 2 }),
  },
  {
    name: "草稿｜拒絕：核准的指紋跟該版本不同",
    expect: foreignKey("mail_draft_approved_revision_fkey"),
    run: async (t, c) => updateDraft(t, (await newDraft(t, c)).id, { approved_revision: 1, approved_digest: "0".repeat(64) }),
  },
  {
    name: "草稿｜拒絕：社團不存在",
    expect: foreignKey("mail_draft_club_id_fkey"),
    run: (t) => insertDraft(t, randomUUID(), randomUUID()),
  },
  ...(["vendor_id", "activity_id", "created_by"] as const).map((column): Case => ({
    name: `草稿｜拒絕：${column} 空白`,
    expect: check(`mail_draft_${column}_present`),
    run: (t, c) => insertDraft(t, c, randomUUID(), { [column]: " " }),
  })),

  // ── mail_draft_revision ──
  {
    name: "版本｜存進去再讀出來，mail-storage 驗證通過",
    expect: "accept",
    run: async (t, c) => {
      const d = await newDraft(t, c);
      const row = await t.selectFrom("mail_draft_revision").selectAll().where("draft_id", "=", d.id).executeTakeFirstOrThrow();
      const result = verifyDraftVersion(Buffer.from(row.content, "utf8"), {
        clubId: row.club_id, draftId: row.draft_id, draftRevision: String(row.revision), sha256: row.digest,
      });
      if (!result.ok) throw new Error(result.code);
    },
  },
  {
    name: "版本｜拒絕：同一版存兩次",
    expect: unique("mail_draft_revision_pkey"),
    run: async (t, c) => insertRevision(t, c, (await newDraft(t, c)).id, 1),
  },
  {
    name: "版本｜拒絕：版本小於 1",
    expect: check("mail_draft_revision_positive"),
    run: async (t, c) => insertRevision(t, c, (await newDraft(t, c)).id, 0),
  },
  {
    name: "版本｜拒絕：指紋不是 64 位小寫 hex",
    expect: check("mail_draft_revision_digest_format"),
    run: async (t, c) => insertRevision(t, c, (await newDraft(t, c)).id, 2, { digest: "ABC" }),
  },
  {
    name: "版本｜拒絕：指紋跟內容不符",
    expect: check("mail_draft_revision_digest_matches"),
    run: async (t, c) => insertRevision(t, c, (await newDraft(t, c)).id, 2, { digest: "0".repeat(64) }),
  },
  {
    name: "版本｜拒絕：內容是別封信",
    expect: check("mail_draft_revision_content_matches"),
    run: async (t, c) => insertRevision(t, c, (await newDraft(t, c)).id, 2, envelope(c, randomUUID(), 2)),
  },
  {
    name: "版本｜拒絕：內容是別的社團",
    expect: check("mail_draft_revision_content_matches"),
    run: async (t, c) => {
      const d = await newDraft(t, c);
      await insertRevision(t, c, d.id, 2, envelope(randomUUID(), d.id, 2));
    },
  },
  {
    name: "版本｜拒絕：內容是別的版本",
    expect: check("mail_draft_revision_content_matches"),
    run: async (t, c) => {
      const d = await newDraft(t, c);
      await insertRevision(t, c, d.id, 2, envelope(c, d.id, 3));
    },
  },
  {
    name: "版本｜拒絕：內容缺欄位",
    expect: check("mail_draft_revision_content_matches"),
    run: async (t, c) => {
      // SHA-256("{}")：指紋正確，所以只會被「內容相符」這條擋下
      const digest = "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";
      await insertRevision(t, c, (await newDraft(t, c)).id, 2, { content: "{}", digest });
    },
  },
  {
    name: "版本｜拒絕：草稿屬於別的社團",
    expect: foreignKey("mail_draft_revision_draft_fkey"),
    run: async (t, c) => insertRevision(t, await otherClub(t), (await newDraft(t, c)).id, 2),
  },
  {
    name: "版本｜拒絕：created_by 空白",
    expect: check("mail_draft_revision_created_by_present"),
    run: async (t, c) => insertRevision(t, c, (await newDraft(t, c)).id, 2, { created_by: " " }),
  },
  {
    name: "版本｜拒絕：修改已存的版本",
    expect: { reject: RESTRICT },
    run: async (t, c) => {
      const d = await newDraft(t, c);
      await t.updateTable("mail_draft_revision").set({ created_by: "other" }).where("draft_id", "=", d.id).execute();
    },
  },

  // ── mail_review_event ──
  ...(["submit", "approve", "reject", "invalidate"] as const).map((action): Case => ({
    name: `審核｜${action} 可以`,
    expect: "accept",
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { action }),
  })),
  {
    name: "審核｜系統自動失效沒有操作人，可以",
    expect: "accept",
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { action: "invalidate", actor: null }),
  },
  ...(["submit", "approve", "reject"] as const).map((action): Case => ({
    name: `審核｜拒絕：${action} 沒有操作人`,
    expect: check("mail_review_event_actor_present"),
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { action, actor: null }),
  })),
  {
    name: "審核｜拒絕：操作人空白",
    expect: check("mail_review_event_actor_present"),
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { actor: " " }),
  },
  {
    name: "審核｜拒絕：不認識的動作",
    expect: check("mail_review_event_action_valid"),
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { action: "auto" as "approve" }),
  },
  {
    name: "審核｜拒絕：版本不存在",
    expect: foreignKey("mail_review_event_revision_fkey"),
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { revision: 2 }),
  },
  {
    name: "審核｜拒絕：指紋跟該版本不同",
    expect: foreignKey("mail_review_event_revision_fkey"),
    run: async (t, c) => insertEvent(t, await newDraft(t, c), { digest: "0".repeat(64) }),
  },
  {
    name: "審核｜拒絕：修改事件",
    expect: { reject: RESTRICT },
    run: async (t, c) => {
      const d = await newDraft(t, c);
      await insertEvent(t, d);
      await t.updateTable("mail_review_event").set({ note: "改掉" }).where("draft_id", "=", d.id).execute();
    },
  },

  // ── mail_send_attempt：核准 ──
  {
    name: "寄送｜已核准可以登記，預設為寄送中",
    expect: "accept",
    run: async (t, c) => {
      const id = await insertAttempt(t, await approvedDraft(t, c));
      const row = await t.selectFrom("mail_send_attempt").select("status").where("id", "=", id).executeTakeFirstOrThrow();
      if (row.status !== "sending") throw new Error("預設狀態不對");
    },
  },
  {
    name: "寄送｜拒絕：還沒核准",
    expect: check("mail_send_attempt_approved"),
    run: async (t, c) => insertAttempt(t, await newDraft(t, c)),
  },
  {
    name: "寄送｜拒絕：核准後改過信，寄舊版",
    expect: check("mail_send_attempt_approved"),
    run: async (t, c) => {
      const d = await approvedDraft(t, c);
      await updateDraft(t, d.id, { current_revision: 2, approved_revision: null, approved_digest: null });
      await insertRevision(t, c, d.id, 2);
      await insertAttempt(t, d);
    },
  },
  rejectAttempt("指紋跟核准的不同", check("mail_send_attempt_approved"), { digest: "0".repeat(64) }),
  {
    name: "寄送｜拒絕：版本不存在（核准檢查先擋下）",
    expect: check("mail_send_attempt_approved"),
    run: async (t, c) => insertAttempt(t, await approvedDraft(t, c), { revision: 9 }),
  },
  {
    name: "寄送｜拒絕：社團不是這封信的社團",
    expect: foreignKey("mail_send_attempt_draft_fkey"),
    run: async (t, c) => insertAttempt(t, await approvedDraft(t, c), { club_id: await otherClub(t) }),
  },

  // ── mail_send_attempt：重複寄送 ──
  secondAttempt("拒絕：寄送中又按一次", unique("mail_send_attempt_one_open_or_sent"), () => ({})),
  secondAttempt("拒絕：結果不明又按一次", unique("mail_send_attempt_one_open_or_sent"), () => ({ status: "unknown" })),
  secondAttempt("拒絕：已寄出又按一次", unique("mail_send_attempt_one_open_or_sent"), sentValues),
  secondAttempt("失敗後可以再寄", "accept", failedValues),

  // ── mail_send_attempt：狀態 ──
  changeAttempt("寄送中 → 已寄出，可以", "accept", sentValues),
  changeAttempt("寄送中 → 失敗，可以", "accept", failedValues),
  changeAttempt("寄送中 → 結果不明，可以", "accept", () => ({ status: "unknown" })),
  ...([
    ["結果不明 → 人工確認已寄出，可以", { status: "sent", resolution: "confirmed_sent" }],
    ["結果不明 → 人工確認沒寄出，可以", { status: "failed", resolution: "confirmed_not_sent" }],
  ] as const).map(([name, values]): Case => ({
    name: `寄送｜${name}`,
    expect: "accept",
    run: async (t, c) => {
      const id = await insertAttempt(t, await approvedDraft(t, c));
      await updateAttempt(t, id, { status: "unknown" });
      await updateAttempt(t, id, { ...values, finished_at: new Date(), resolved_by: USER, resolved_at: new Date() });
    },
  })),
  ...([
    ["已寄出改回寄送中", sentValues, { status: "sending", finished_at: null, gmail_message_id: null }],
    ["已寄出改成失敗", sentValues, { status: "failed", gmail_message_id: null }],
    ["失敗改回寄送中", failedValues, { status: "sending", finished_at: null }],
    ["結果不明改回寄送中", () => ({ status: "unknown" as const }), { status: "sending" }],
  ] as const).map(([name, first, second]): Case => ({
    name: `寄送｜拒絕：${name}`,
    expect: check("mail_send_attempt_status_change"),
    run: async (t, c) => {
      const id = await insertAttempt(t, await approvedDraft(t, c));
      await updateAttempt(t, id, first());
      await updateAttempt(t, id, second);
    },
  })),
  ...([
    ["版本", { revision: 2 }],
    ["指紋", { digest: "0".repeat(64) }],
    ["開始時間", { started_at: new Date(0) }],
    ["登記人", { requested_by: "other" }],
    ["Message-ID", { message_id_header: "<other@example.com>" }],
  ] as const).map(([name, values]) => changeAttempt(`登記後改${name}`, check("mail_send_attempt_identity_fixed"), () => values)),
  rejectAttempt("不認識的狀態", check("mail_send_attempt_status_valid"), { status: "queued" as "sending" }),
  changeAttempt("已寄出卻沒有 Gmail ID 也沒有人工確認", check("mail_send_attempt_sent_has_evidence"), () => ({
    status: "sent", finished_at: new Date(),
  })),
  changeAttempt("已寄出卻沒有結束時間", check("mail_send_attempt_finished_matches_status"), () => ({
    ...sentValues(), finished_at: null,
  })),
  changeAttempt("失敗卻沒有結束時間", check("mail_send_attempt_finished_matches_status"), () => ({ status: "failed" })),
  changeAttempt("寄送中卻有結束時間", check("mail_send_attempt_finished_matches_status"), () => ({ finished_at: new Date() })),
  changeAttempt("結果不明卻有結束時間", check("mail_send_attempt_finished_matches_status"), () => ({
    status: "unknown", finished_at: new Date(),
  })),

  // ── mail_send_attempt：ID 與人工確認 ──
  changeAttempt("寄送中就有 Gmail ID", check("mail_send_attempt_gmail_id_only_sent"), () => ({ gmail_message_id: "gmail-1" })),
  changeAttempt("Gmail ID 空白", check("mail_send_attempt_gmail_id_only_sent"), () => ({ ...sentValues(), gmail_message_id: " " })),
  rejectAttempt("Message-ID 有換行", check("mail_send_attempt_message_id_format"), {
    message_id_header: "<a@example.com>\r\nBcc: x@example.com",
  }),
  rejectAttempt("Message-ID 沒有角括號", check("mail_send_attempt_message_id_format"), { message_id_header: "a@example.com" }),
  {
    name: "寄送｜拒絕：Message-ID 重複",
    expect: unique("mail_send_attempt_message_id_header_key"),
    run: async (t, c) => {
      const same = { message_id_header: "<same@example.com>" };
      await insertAttempt(t, await approvedDraft(t, c), same);
      await insertAttempt(t, await approvedDraft(t, c), same);
    },
  },
  {
    name: "寄送｜拒絕：Gmail ID 重複",
    expect: unique("mail_send_attempt_gmail_message_id_key"),
    run: async (t, c) => {
      const values = sentValues();
      await updateAttempt(t, await insertAttempt(t, await approvedDraft(t, c)), values);
      await updateAttempt(t, await insertAttempt(t, await approvedDraft(t, c)), values);
    },
  },
  changeAttempt("人工確認沒有填確認人", check("mail_send_attempt_resolution_complete"), () => ({
    status: "failed", finished_at: new Date(), resolution: "confirmed_not_sent", resolved_at: new Date(),
  })),
  changeAttempt("有確認人卻沒有確認結果", check("mail_send_attempt_resolution_complete"), () => ({
    ...failedValues(), resolved_by: USER, resolved_at: new Date(),
  })),
  changeAttempt("確認已寄出，狀態卻是失敗", check("mail_send_attempt_resolution_matches_status"), () => ({
    ...failedValues(), resolution: "confirmed_sent", resolved_by: USER, resolved_at: new Date(),
  })),
  changeAttempt("確認沒寄出，狀態卻是已寄出", check("mail_send_attempt_resolution_matches_status"), () => ({
    ...sentValues(), resolution: "confirmed_not_sent", resolved_by: USER, resolved_at: new Date(),
  })),
  changeAttempt("不認識的確認結果", check("mail_send_attempt_resolution_matches_status"), () => ({
    ...failedValues(), resolution: "maybe" as "confirmed_sent", resolved_by: USER, resolved_at: new Date(),
  })),
  rejectAttempt("登記人空白", check("mail_send_attempt_requested_by_present"), { requested_by: " " }),
  changeAttempt("錯誤代碼不是短代碼", check("mail_send_attempt_error_code_format"), () => ({
    ...failedValues(), error_code: "Bearer abc",
  })),
  changeAttempt("錯誤說明超過 200 字", check("mail_send_attempt_error_summary_short"), () => ({
    ...failedValues(), error_summary: "字".repeat(201),
  })),

  // ── 刪除 ──
  ...(["mail_draft", "mail_draft_revision", "mail_review_event", "mail_send_attempt"] as const).map((table): Case => ({
    name: `刪除｜拒絕：直接刪 ${table}`,
    expect: { reject: RESTRICT },
    run: async (t, c) => {
      const d = await approvedDraft(t, c);
      await insertEvent(t, d);
      await insertAttempt(t, d);
      await sql`delete from ${sql.table(table)} where ${sql.ref(table === "mail_draft" ? "id" : "draft_id")} = ${d.id}`.execute(t);
    },
  })),
  {
    name: "刪除｜拒絕：清空整張表（truncate）",
    expect: { reject: RESTRICT },
    run: (t) => sql`truncate mail_review_event`.execute(t),
  },
  {
    name: "刪除｜刪社團時，四張表一起刪掉",
    expect: "accept",
    run: async (t) => {
      const c = await otherClub(t);
      const d = await approvedDraft(t, c);
      await insertEvent(t, d);
      await insertAttempt(t, d);
      await t.deleteFrom("club").where("id", "=", c).execute();
      await checkDeferred(t);
      for (const [table, column, id] of [
        ["mail_draft", "id", d.id], ["mail_draft_revision", "draft_id", d.id],
        ["mail_review_event", "draft_id", d.id], ["mail_send_attempt", "draft_id", d.id],
      ]) {
        const left = await sql`select 1 from ${sql.table(table)} where ${sql.ref(column)} = ${id}`.execute(t);
        if (left.rows.length > 0) throw new Error(`${table} 還有資料`);
      }
    },
  },
];
