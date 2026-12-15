// 成員名單的資料庫查詢（club_member 表）。只能在伺服器端 import。

import type { Kysely } from "kysely";

import { getDb, type Database } from "./db/index.ts";
import type { MemberDirectory } from "./members.ts";

/**
 * 用資料庫查成員名單。不傳 db 時，第一次查詢才連資料庫（getDb），
 * 所以只是 import 這個檔案、或還沒設定 DATABASE_URL 時都不會出錯。
 */
export function dbMemberDirectory(db?: Kysely<Database>): MemberDirectory {
  return {
    async findByEmail(email) {
      // 成員＋社團名稱一次查完（M2：側邊欄不用再另外查社團名稱）
      const row = await (db ?? getDb())
        .selectFrom("club_member")
        .leftJoin("club", "club.id", "club_member.club_id")
        .select(["club_member.club_id", "club_member.role", "club.name as club_name"])
        .where("club_member.email", "=", email)
        .executeTakeFirst();
      if (!row) return null;
      return row.club_name ? { clubId: row.club_id, role: row.role, clubName: row.club_name } : { clubId: row.club_id, role: row.role };
    },
  };
}
