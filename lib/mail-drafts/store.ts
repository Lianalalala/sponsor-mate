// 草稿存取（D-032：處理中的草稿全文、版本、審核事件存 Neon；表的規則見 migration 008）。只能在伺服器端 import。
// 呼叫端要先確認登入者是這個社團的公關長；每個查詢都用 club_id 限定範圍。

import { randomUUID } from "node:crypto";

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import type { ReviewDraft } from "../mail-review/types.ts";
import { deserialize, serialize } from "./compose.ts";

export class DraftStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DraftStoreError";
  }
}

export interface StoredDraft {
  id: string;
  vendorId: string;
  eventId: string;
  revision: number;
  approved: boolean;
  /** 曾經核准過、但之後又修改（核准失效） */
  invalidated: boolean;
  draft: ReviewDraft;
  updatedAt: Date;
}

export async function listDrafts(db: Kysely<Database>, clubId: string, eventId: string): Promise<StoredDraft[]> {
  const rows = await db
    .selectFrom("mail_draft as d")
    .innerJoin("mail_draft_revision as r", (join) => join.onRef("r.draft_id", "=", "d.id").onRef("r.revision", "=", "d.current_revision"))
    .select(["d.id", "d.vendor_id", "d.activity_id", "d.current_revision", "d.approved_revision", "d.updated_at", "r.content", "r.digest"])
    .select((eb) =>
      eb
        .exists(eb.selectFrom("mail_review_event as e").select("e.id").whereRef("e.draft_id", "=", "d.id").where("e.action", "=", "invalidate"))
        .as("has_invalidation"),
    )
    .where("d.club_id", "=", clubId)
    .where("d.activity_id", "=", eventId)
    .orderBy("d.created_at", "asc")
    .execute();
  const out: StoredDraft[] = [];
  for (const row of rows) {
    const draft = deserialize(row, { draftId: row.id, clubId, revision: row.current_revision });
    if (!draft) continue; // 指紋或歸屬對不上的不顯示，也不能寄
    const approved = row.approved_revision === row.current_revision;
    out.push({
      id: row.id,
      vendorId: row.vendor_id,
      eventId: row.activity_id,
      revision: row.current_revision,
      approved,
      invalidated: !approved && Boolean(row.has_invalidation),
      draft,
      updatedAt: row.updated_at as Date,
    });
  }
  return out;
}

/** 讀一封草稿的目前版本（重寫後給對話卡片更新內容用） */
export async function getDraft(db: Kysely<Database>, clubId: string, draftId: string): Promise<ReviewDraft | null> {
  const row = await db
    .selectFrom("mail_draft as d")
    .innerJoin("mail_draft_revision as r", (join) => join.onRef("r.draft_id", "=", "d.id").onRef("r.revision", "=", "d.current_revision"))
    .select(["d.current_revision", "r.content", "r.digest"])
    .where("d.id", "=", draftId)
    .where("d.club_id", "=", clubId)
    .executeTakeFirst();
  return row ? deserialize(row, { draftId, clubId, revision: row.current_revision }) : null;
}

export async function findDraftId(db: Kysely<Database>, clubId: string, eventId: string, vendorId: string): Promise<string | null> {
  const row = await db
    .selectFrom("mail_draft")
    .select("id")
    .where("club_id", "=", clubId)
    .where("activity_id", "=", eventId)
    .where("vendor_id", "=", vendorId)
    .executeTakeFirst();
  return row?.id ?? null;
}

/** 新草稿：先決定 ID（ReviewDraft 的 id 要跟資料庫的一樣），同一個交易建草稿和第一版 */
export async function createDraft(
  db: Kysely<Database>,
  input: { clubId: string; eventId: string; vendorId: string; createdBy: string; make: (draftId: string) => ReviewDraft },
): Promise<string> {
  const id = randomUUID();
  const draft = input.make(id);
  const { content, digest } = serialize(draft);
  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto("mail_draft")
      .values({ id, club_id: input.clubId, vendor_id: input.vendorId, activity_id: input.eventId, current_revision: 1, created_by: input.createdBy })
      .execute();
    await trx
      .insertInto("mail_draft_revision")
      .values({ draft_id: id, club_id: input.clubId, revision: 1, content, digest, created_by: input.createdBy })
      .execute();
  });
  return id;
}

/**
 * 存修改：新增下一版，核准一律清掉（改過就要重新核准，E01）。
 * expectedRevision 對不上代表有人剛改過，整筆不寫，請重新整理。
 */
export async function saveEdit(
  db: Kysely<Database>,
  input: { clubId: string; draftId: string; expectedRevision: number; actor: string; subject: string; body: string },
): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom("mail_draft")
      .select(["current_revision", "approved_revision", "approved_digest"])
      .where("id", "=", input.draftId)
      .where("club_id", "=", input.clubId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new DraftStoreError("找不到這封草稿，請重新整理。");
    if (row.current_revision !== input.expectedRevision) throw new DraftStoreError("這封草稿剛剛被改過了，請重新整理後再修改。");
    const current = await trx
      .selectFrom("mail_draft_revision")
      .select(["content", "digest"])
      .where("draft_id", "=", input.draftId)
      .where("revision", "=", row.current_revision)
      .executeTakeFirstOrThrow();
    const old = deserialize(current, { draftId: input.draftId, clubId: input.clubId, revision: row.current_revision });
    if (!old) throw new DraftStoreError("草稿內容驗證失敗，請聯絡專案開發者。");
    const next = row.current_revision + 1;
    if (old.subject === input.subject && old.body === input.body) return row.current_revision; // 沒改就不新增版本
    const { content, digest } = serialize({ ...old, revision: String(next), subject: input.subject, body: input.body });
    await trx
      .updateTable("mail_draft")
      .set({ current_revision: next, approved_revision: null, approved_digest: null, updated_at: sql`now()` })
      .where("id", "=", input.draftId)
      .execute();
    await trx
      .insertInto("mail_draft_revision")
      .values({ draft_id: input.draftId, club_id: input.clubId, revision: next, content, digest, created_by: input.actor })
      .execute();
    if (row.approved_revision !== null && row.approved_digest !== null) {
      await trx
        .insertInto("mail_review_event")
        .values({ draft_id: input.draftId, revision: row.approved_revision, digest: row.approved_digest, action: "invalidate", actor: null, note: "draft_changed" })
        .execute();
    }
    await sql`set constraints all immediate`.execute(trx);
    return next;
  });
}

/**
 * 整封換成新內容（用最新資料重寫）：新增下一版、清掉核准、寫一筆 invalidate 事件（跟 saveEdit 相同）。
 * 已寄出、寄送中或結果不明的信不能重寫。
 */
export async function replaceDraft(
  db: Kysely<Database>,
  input: { clubId: string; draftId: string; expectedRevision: number; actor: string; make: (revision: number) => ReviewDraft },
): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom("mail_draft")
      .select(["current_revision", "approved_revision", "approved_digest"])
      .where("id", "=", input.draftId)
      .where("club_id", "=", input.clubId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new DraftStoreError("找不到這封草稿，請重新整理。");
    if (row.current_revision !== input.expectedRevision) throw new DraftStoreError("這封草稿剛剛被改過了，請重新整理後再試。");
    const busy = await trx.selectFrom("mail_send_attempt").select("status")
      .where("draft_id", "=", input.draftId).where("status", "in", ["sending", "unknown", "sent"]).executeTakeFirst();
    if (busy) throw new DraftStoreError(busy.status === "sent" ? "這封信已經寄出，不能重寫。" : "這封信正在寄送中或結果不明，不能重寫。");
    const next = row.current_revision + 1;
    const { content, digest } = serialize(input.make(next));
    await trx
      .updateTable("mail_draft")
      .set({ current_revision: next, approved_revision: null, approved_digest: null, updated_at: sql`now()` })
      .where("id", "=", input.draftId)
      .execute();
    await trx
      .insertInto("mail_draft_revision")
      .values({ draft_id: input.draftId, club_id: input.clubId, revision: next, content, digest, created_by: input.actor })
      .execute();
    if (row.approved_revision !== null && row.approved_digest !== null) {
      await trx
        .insertInto("mail_review_event")
        .values({ draft_id: input.draftId, revision: row.approved_revision, digest: row.approved_digest, action: "invalidate", actor: null, note: "draft_regenerated" })
        .execute();
    }
    await sql`set constraints all immediate`.execute(trx);
    return next;
  });
}

/** 核准目前這一版（逐封人工核准，E01）。版本對不上就不核准 */
export async function approveDraft(
  db: Kysely<Database>,
  input: { clubId: string; draftId: string; revision: number; actor: string },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom("mail_draft")
      .select(["current_revision", "approved_revision"])
      .where("id", "=", input.draftId)
      .where("club_id", "=", input.clubId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new DraftStoreError("找不到這封草稿，請重新整理。");
    if (row.current_revision !== input.revision) throw new DraftStoreError("你核准的不是最新版本，請重新整理後再看一次。");
    if (row.approved_revision === input.revision) return;
    const current = await trx
      .selectFrom("mail_draft_revision")
      .select(["content", "digest"])
      .where("draft_id", "=", input.draftId)
      .where("revision", "=", input.revision)
      .executeTakeFirstOrThrow();
    const draft = deserialize(current, { draftId: input.draftId, clubId: input.clubId, revision: input.revision });
    if (!draft) throw new DraftStoreError("草稿內容驗證失敗，請聯絡專案開發者。");
    if (draft.to.length === 0) throw new DraftStoreError("這家廠商沒有 Email，不能核准寄出，請改用其他管道聯絡。");
    await trx
      .insertInto("mail_review_event")
      .values({ draft_id: input.draftId, revision: input.revision, digest: current.digest, action: "approve", actor: input.actor })
      .execute();
    await trx
      .updateTable("mail_draft")
      .set({ approved_revision: input.revision, approved_digest: current.digest, updated_at: sql`now()` })
      .where("id", "=", input.draftId)
      .execute();
  });
}
