// 送審與退回（M9）：組員沒有「自行寄信」權限時，按「送公關長審核」寫一筆 submit；
// 公關長在待辦看到同一封信，可以核准並寄出（approveDraft＋寄信 API），或退回（寫一筆 reject，附一句原因）。
// mail_review_event 只新增、不修改（migration 008 的 trigger）。只能在伺服器端 import。

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import { DraftStoreError } from "./store.ts";

export { cleanRejectNote, MAX_REJECT_NOTE } from "./review-text.ts";

async function lockCurrent(trx: Kysely<Database>, clubId: string, draftId: string, revision: number) {
  const row = await trx.selectFrom("mail_draft").select(["current_revision", "approved_revision"])
    .where("id", "=", draftId).where("club_id", "=", clubId).forUpdate().executeTakeFirst();
  if (!row) throw new DraftStoreError("找不到這封草稿，請重新整理。");
  if (row.current_revision !== revision) throw new DraftStoreError("這封草稿剛剛被改過了，請重新整理後再看一次。");
  const current = await trx.selectFrom("mail_draft_revision").select("digest")
    .where("draft_id", "=", draftId).where("revision", "=", revision).executeTakeFirstOrThrow();
  const busy = await trx.selectFrom("mail_send_attempt").select("status")
    .where("draft_id", "=", draftId).where("status", "in", ["sending", "unknown", "sent"]).executeTakeFirst();
  if (busy) throw new DraftStoreError(busy.status === "sent" ? "這封信已經寄出了。" : "這封信正在寄送中或結果不明。");
  const last = await trx.selectFrom("mail_review_event").select(["action", "revision"])
    .where("draft_id", "=", draftId).where("action", "in", ["submit", "reject"])
    .orderBy("created_at", "desc").orderBy("id", "desc").executeTakeFirst();
  return { row, digest: current.digest, last };
}

/** 送公關長審核目前這一版；同一版重複送審不會多寫一筆 */
export async function submitDraft(db: Kysely<Database>, input: { clubId: string; draftId: string; revision: number; actor: string }): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { row, digest, last } = await lockCurrent(trx, input.clubId, input.draftId, input.revision);
    if (row.approved_revision === input.revision) throw new DraftStoreError("這封信已經核准了。");
    if (last?.action === "submit" && last.revision === input.revision) return;
    await trx.insertInto("mail_review_event")
      .values({ draft_id: input.draftId, revision: input.revision, digest, action: "submit", actor: input.actor }).execute();
    await trx.updateTable("mail_draft").set({ updated_at: sql`now()` }).where("id", "=", input.draftId).execute();
  });
}

/** 退回：只能退回「目前這一版、正在送審」的信 */
export async function rejectDraft(db: Kysely<Database>, input: { clubId: string; draftId: string; revision: number; actor: string; note: string }): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { row, digest, last } = await lockCurrent(trx, input.clubId, input.draftId, input.revision);
    if (row.approved_revision === input.revision) throw new DraftStoreError("這封信已經核准了，不能退回。");
    if (last?.action !== "submit" || last.revision !== input.revision) throw new DraftStoreError("這封信目前不在送審中，請重新整理。");
    await trx.insertInto("mail_review_event")
      .values({ draft_id: input.draftId, revision: input.revision, digest, action: "reject", actor: input.actor, note: input.note }).execute();
    await trx.updateTable("mail_draft").set({ updated_at: sql`now()` }).where("id", "=", input.draftId).execute();
  });
}
