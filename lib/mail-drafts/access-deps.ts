// authorizeDraft 的正式讀取函式（Neon）。只能在伺服器端 import。

import type { Kysely } from "kysely";

import { assigneeOf } from "../assignments/store.ts";
import type { Database } from "../db/index.ts";
import type { DraftAccessDeps } from "./access.ts";

export function dbDraftAccess(db: Kysely<Database>, clubId: string): DraftAccessDeps {
  return {
    assigneeOf: (eventId, vendorId) => assigneeOf(db, clubId, eventId, vendorId),
    draftTarget: async (draftId) => {
      const row = await db.selectFrom("mail_draft").select(["activity_id", "vendor_id"]).where("id", "=", draftId).where("club_id", "=", clubId).executeTakeFirst();
      return row ? { eventId: row.activity_id, vendorId: row.vendor_id } : null;
    },
    membersCanSend: async () => Boolean((await db.selectFrom("club").select("members_can_send").where("id", "=", clubId).executeTakeFirst())?.members_can_send),
  };
}
