// 分配廠商的資料存取（vendor_assignment，M7）。只能在伺服器端 import。
// 呼叫端（service.ts）要先用最新資料檢查過；每個查詢都用 club_id 限定範圍。

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";

export interface AssignmentRow {
  eventId: string;
  vendorId: string;
  assigneeEmail: string;
  assignedBy: string;
  assignedAt: Date;
}

/** 一筆變更：assigneeEmail 是 null 代表取消分配 */
export interface AssignmentEntry {
  vendorId: string;
  assigneeEmail: string | null;
}

const columns = ["event_id", "vendor_id", "assignee_email", "assigned_by", "assigned_at"] as const;
const toRow = (r: { event_id: string; vendor_id: string; assignee_email: string; assigned_by: string; assigned_at: Date }): AssignmentRow => ({
  eventId: r.event_id, vendorId: r.vendor_id, assigneeEmail: r.assignee_email, assignedBy: r.assigned_by, assignedAt: r.assigned_at,
});

export async function listAssignments(db: Kysely<Database>, clubId: string, eventId?: string): Promise<AssignmentRow[]> {
  let q = db.selectFrom("vendor_assignment").select(columns).where("club_id", "=", clubId);
  if (eventId) q = q.where("event_id", "=", eventId);
  return (await q.orderBy("assigned_at", "asc").execute()).map(toRow);
}

export async function assigneeOf(db: Kysely<Database>, clubId: string, eventId: string, vendorId: string): Promise<string | null> {
  const row = await db.selectFrom("vendor_assignment").select("assignee_email")
    .where("club_id", "=", clubId).where("event_id", "=", eventId).where("vendor_id", "=", vendorId).executeTakeFirst();
  return row?.assignee_email ?? null;
}

/**
 * 同一個交易套用多筆變更，回傳變更前的狀態（給「復原」用）。
 * (club_id, event_id, vendor_id) 是主鍵：同一家廠商在同一活動只會有一筆，再分配一次就是改負責人。
 */
export async function applyAssignmentEntries(
  db: Kysely<Database>,
  input: { clubId: string; eventId: string; actor: string; entries: readonly AssignmentEntry[] },
): Promise<AssignmentEntry[]> {
  if (input.entries.length === 0) return [];
  const vendorIds = input.entries.map((e) => e.vendorId);
  return db.transaction().execute(async (trx) => {
    const before = await trx.selectFrom("vendor_assignment").select(["vendor_id", "assignee_email"])
      .where("club_id", "=", input.clubId).where("event_id", "=", input.eventId).where("vendor_id", "in", vendorIds)
      .forUpdate().execute();
    const previous = new Map(before.map((r) => [r.vendor_id, r.assignee_email]));
    const removals = input.entries.filter((e) => e.assigneeEmail === null).map((e) => e.vendorId);
    const upserts = input.entries.filter((e): e is { vendorId: string; assigneeEmail: string } => e.assigneeEmail !== null);
    if (removals.length) {
      await trx.deleteFrom("vendor_assignment")
        .where("club_id", "=", input.clubId).where("event_id", "=", input.eventId).where("vendor_id", "in", removals).execute();
    }
    if (upserts.length) {
      await trx.insertInto("vendor_assignment")
        .values(upserts.map((e) => ({
          club_id: input.clubId, event_id: input.eventId, vendor_id: e.vendorId,
          assignee_email: e.assigneeEmail.trim().toLowerCase(), assigned_by: input.actor,
        })))
        .onConflict((oc) => oc.columns(["club_id", "event_id", "vendor_id"]).doUpdateSet({
          assignee_email: (eb) => eb.ref("excluded.assignee_email"),
          assigned_by: (eb) => eb.ref("excluded.assigned_by"),
          assigned_at: sql`now()`,
        }))
        .execute();
    }
    return input.entries.map((e) => ({ vendorId: e.vendorId, assigneeEmail: previous.get(e.vendorId) ?? null }));
  });
}
