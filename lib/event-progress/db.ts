// 招商進度用的資料（M12）。只能在伺服器端 import。
// 目前只讀得到「已寄出」（寄信紀錄在 Neon）；分配資料在 B 線的 vendor_assignment，M13 合併後在這裡補上。

import type { Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import type { EventVendorLink } from "./aggregate.ts";

/** 這個社團已寄出的（活動, 廠商）組合 */
export async function loadSentLinks(db: Kysely<Database>, clubId: string): Promise<EventVendorLink[]> {
  const rows = await db
    .selectFrom("mail_send_attempt as a")
    .innerJoin("mail_draft as d", (join) => join.onRef("d.id", "=", "a.draft_id").onRef("d.club_id", "=", "a.club_id"))
    .select(["d.activity_id", "d.vendor_id"])
    .where("a.club_id", "=", clubId)
    .where("a.status", "=", "sent")
    .distinct()
    .execute();
  return rows.map((r) => ({ eventId: r.activity_id, vendorId: r.vendor_id }));
}
