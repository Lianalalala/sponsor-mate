// 邀約信頁面顯示每封草稿的寄送狀態（最新一次寄送作業）。只能在伺服器端 import。

import type { Kysely } from "kysely";

import type { Database, MailSendStatus } from "../db/index.ts";

export async function sendStatusByDraft(db: Kysely<Database>, clubId: string, draftIds: string[]): Promise<Map<string, MailSendStatus>> {
  if (draftIds.length === 0) return new Map();
  const rows = await db.selectFrom("mail_send_attempt").select(["draft_id", "status"])
    .where("club_id", "=", clubId).where("draft_id", "in", draftIds)
    .orderBy("started_at", "desc").execute();
  const latest = new Map<string, MailSendStatus>();
  for (const row of rows) if (!latest.has(row.draft_id)) latest.set(row.draft_id, row.status);
  return latest;
}
