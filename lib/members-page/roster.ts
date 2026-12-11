// 成員與權限頁：讀社團成員名單、移除組員、組員權限總開關（D-020、D-034）。只能在伺服器端 import。
// 呼叫端要先確認登入者是這個社團的公關長；每個寫入也會再用 club_id＋公關長身分限制範圍。

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import type { MemberRole } from "../members.ts";

export interface RosterMember {
  email: string;
  role: MemberRole;
  invitedBy: string | null;
  addedAt: Date;
  /** 用這個 email 登入過系統 */
  joined: boolean;
  displayName: string | null;
  title: string | null;
  cohort: string | null;
}

export async function listRoster(db: Kysely<Database>, clubId: string): Promise<RosterMember[]> {
  // Better Auth 的 user 表不在我們的型別裡，用 SQL 依 email 對上（名單的 email 一律小寫）
  const result = await sql<{
    email: string;
    role: MemberRole;
    invited_by_email: string | null;
    created_at: Date;
    user_id: string | null;
    display_name: string | null;
    title: string | null;
    cohort: string | null;
  }>`
    select m.email, m.role, m.invited_by_email, m.created_at, u.id as user_id,
           p.display_name, p.title, p.cohort
    from club_member m
    left join "user" u on lower(u.email) = m.email
    left join user_profile p on p.user_id = u.id
    where m.club_id = ${clubId}
    order by (m.role = 'pr_lead') desc, m.created_at asc
  `.execute(db);
  return result.rows.map((r) => ({
    email: r.email,
    role: r.role,
    invitedBy: r.invited_by_email,
    addedAt: r.created_at,
    joined: r.user_id !== null,
    displayName: r.display_name,
    title: r.title,
    cohort: r.cohort,
  }));
}

/** 只能移除組員，不能移除公關長（包括自己）；只動登入者自己社團的名單 */
export async function removeMember(db: Kysely<Database>, clubId: string, email: string): Promise<boolean> {
  const result = await db
    .deleteFrom("club_member")
    .where("club_id", "=", clubId)
    .where("email", "=", email.trim().toLowerCase())
    .where("role", "=", "member")
    .executeTakeFirst();
  return Number(result.numDeletedRows) === 1;
}

export async function readMembersCanSend(db: Kysely<Database>, clubId: string): Promise<boolean> {
  const row = await db.selectFrom("club").select("members_can_send").where("id", "=", clubId).executeTakeFirst();
  return row?.members_can_send ?? false;
}

export async function setMembersCanSend(db: Kysely<Database>, clubId: string, value: boolean): Promise<void> {
  await db.updateTable("club").set({ members_can_send: value }).where("id", "=", clubId).execute();
}
