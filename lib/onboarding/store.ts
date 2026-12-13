// onboarding 需要讀寫的資料庫函式。只能在伺服器端 import。
// 每個函式都由呼叫端傳入「已驗證 Session 的登入者」，不接受前端指定 user id 或 clubId。

import { sql, type Kysely } from "kysely";

import { validateClubName } from "../club-name.ts";
import type { Database } from "../db/index.ts";
import type { ProfileInput } from "./profile.ts";

export interface StoredProfile extends ProfileInput {
  onboardingDone: boolean;
}

export async function readProfile(db: Kysely<Database>, userId: string): Promise<StoredProfile | null> {
  const row = await db
    .selectFrom("user_profile")
    .select(["display_name", "title", "cohort", "onboarding_completed_at"])
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!row) return null;
  return {
    displayName: row.display_name,
    title: row.title,
    cohort: row.cohort,
    onboardingDone: row.onboarding_completed_at !== null,
  };
}

export async function saveProfile(db: Kysely<Database>, userId: string, profile: ProfileInput): Promise<void> {
  await db
    .insertInto("user_profile")
    .values({ user_id: userId, display_name: profile.displayName, title: profile.title, cohort: profile.cohort })
    .onConflict((oc) =>
      oc.column("user_id").doUpdateSet({
        display_name: profile.displayName,
        title: profile.title,
        cohort: profile.cohort,
        updated_at: sql`now()`,
      }),
    )
    .execute();
}

export async function markOnboardingDone(db: Kysely<Database>, userId: string): Promise<void> {
  await db
    .updateTable("user_profile")
    .set({ onboarding_completed_at: sql`coalesce(onboarding_completed_at, now())`, updated_at: sql`now()` })
    .where("user_id", "=", userId)
    .execute();
}

/** 公關長修改社團名稱（D-029 的「之後公關長編輯名稱」）。只改登入者自己社團的那一列 */
export async function renameClub(
  db: Kysely<Database>,
  lead: { clubId: string; email: string },
  rawName: unknown,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const checked = validateClubName(rawName);
  if (!checked.ok) return checked;
  const result = await db
    .updateTable("club")
    .set({ name: checked.name })
    .where("id", "=", lead.clubId)
    // 再確認一次他是這個社團的公關長，不只靠頁面判斷
    .where(({ exists, selectFrom }) =>
      exists(
        selectFrom("club_member")
          .select("club_member.id")
          .where("club_member.club_id", "=", lead.clubId)
          .where("club_member.email", "=", lead.email.toLowerCase())
          .where("club_member.role", "=", "pr_lead"),
      ),
    )
    .executeTakeFirst();
  if (Number(result.numUpdatedRows) !== 1) return { ok: false, message: "沒有權限修改這個社團的名稱" };
  return { ok: true };
}

/**
 * 把組員加進名單。一人只能屬於一個社團（D-028）：已經在任何社團名單上的 email 會略過並回報。
 * 呼叫端要先確認登入者是這個社團的公關長。
 */
export async function inviteMembers(
  db: Kysely<Database>,
  lead: { clubId: string; email: string },
  emails: string[],
): Promise<{ added: string[]; skipped: string[] }> {
  const inserted = await db
    .insertInto("club_member")
    .values(emails.map((email) => ({ club_id: lead.clubId, email, role: "member" as const, invited_by_email: lead.email.toLowerCase() })))
    .onConflict((oc) => oc.column("email").doNothing())
    .returning("email")
    .execute();
  const added = inserted.map((row) => row.email);
  return { added, skipped: emails.filter((email) => !added.includes(email)) };
}
