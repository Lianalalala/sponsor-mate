// 讀社團所有草稿的狀態（廠商頁、待辦用）。只能在伺服器端 import。
// 只讀 Neon 的草稿、審核事件、寄送作業，不讀信件全文；每個查詢都用 club_id 限定範圍。

import type { Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import { sendStatusByDraft } from "../mail-send-store/status.ts";
import { draftState, type DraftState, type ReviewFact } from "./status.ts";

export interface DraftSummary {
  draftId: string;
  eventId: string;
  vendorId: string;
  createdBy: string;
  updatedAt: Date;
  revision: number;
  state: DraftState;
}

export async function loadDraftSummaries(db: Kysely<Database>, clubId: string): Promise<DraftSummary[]> {
  const drafts = await db.selectFrom("mail_draft")
    .select(["id", "vendor_id", "activity_id", "current_revision", "approved_revision", "created_by", "updated_at"])
    .where("club_id", "=", clubId).execute();
  if (drafts.length === 0) return [];
  const ids = drafts.map((d) => d.id);
  const [events, sends] = await Promise.all([
    db.selectFrom("mail_review_event as e").innerJoin("mail_draft as d", "d.id", "e.draft_id")
      .select(["e.draft_id", "e.revision", "e.action", "e.note", "e.created_at"])
      .where("d.club_id", "=", clubId).where("e.action", "in", ["submit", "reject", "approve"]).execute(),
    sendStatusByDraft(db, clubId, ids),
  ]);
  const byDraft = new Map<string, ReviewFact[]>();
  for (const e of events) {
    const list = byDraft.get(e.draft_id) ?? [];
    list.push({ action: e.action, revision: e.revision, note: e.note, at: e.created_at as Date });
    byDraft.set(e.draft_id, list);
  }
  return drafts.map((d) => ({
    draftId: d.id, eventId: d.activity_id, vendorId: d.vendor_id, createdBy: d.created_by, updatedAt: d.updated_at as Date, revision: d.current_revision,
    state: draftState({ currentRevision: d.current_revision, approvedRevision: d.approved_revision, sendStatus: sends.get(d.id) ?? null, reviews: byDraft.get(d.id) ?? [] }),
  }));
}
