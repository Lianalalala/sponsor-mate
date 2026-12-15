// 重設社團、刪除自己的帳號（M11）。只能在伺服器端 import。
//
// 規則：
// - 重設社團：只有公關長。刪除這個社團在 Neon 的所有資料（lib/account/tables.ts 列出的表）、
//   社團所有成員的個人資料（user_profile），之後撤銷社團 Google 帳號的 refresh token。
// - 刪除我的帳號：組員＝移出社團＋刪個人資料＋刪 Better Auth 的 user／session／account。
//   公關長＝社團還有其他成員時拒絕（請先移除成員或改用重設社團）；只剩自己時＝重設社團＋刪自己的帳號。
// - 所有資料庫刪除在同一個交易裡；角色、成員數在交易裡（鎖住社團那一列後）再查一次，不信任畫面送來的資料。
// - Google token 撤銷、把試算表移到垃圾桶都在交易成功之後做，失敗不影響資料刪除，只記錄固定代碼。
//
// 這個檔案不讀環境變數、不直接呼叫 Google：資料庫與 Google 請求都由呼叫端傳入，測試時換成假的。

import { sql, type Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import type { MemberRole } from "../members.ts";
import { OPTIONAL_CLUB_TABLES } from "./tables.ts";

// ───────────────────────── 交易內的資料庫操作 ─────────────────────────

export interface PurgeTx {
  /** 這個 Email 屬於哪個社團、什麼角色（Email 會先轉小寫） */
  findMember(email: string): Promise<{ clubId: string; role: MemberRole } | null>;
  /** 鎖住社團那一列（select … for update），回傳名稱、試算表 ID */
  lockClub(clubId: string): Promise<{ name: string; spreadsheetId: string | null } | null>;
  countOtherMembers(clubId: string, email: string): Promise<number>;
  /** 社團成員中已經登入過的人的 Better Auth user id */
  memberUserIds(clubId: string): Promise<string[]>;
  /** 加密的 refresh token；沒有連接或已失效時是 null */
  readEncryptedToken(clubId: string): Promise<string | null>;
  deleteProfiles(userIds: string[]): Promise<void>;
  /** 刪除 club 那一列，其他表由外鍵連帶刪除 */
  deleteClub(clubId: string): Promise<void>;
  /** 其他分支新增的表（存在才處理）：連帶刪除後若還有剩，直接刪 */
  sweepOptionalTables(clubId: string): Promise<void>;
  deleteMember(clubId: string, email: string): Promise<void>;
  /** 刪 Better Auth 的 session、account、user */
  deleteAuthUser(userId: string): Promise<void>;
}

export interface PurgeStore {
  transaction<T>(run: (tx: PurgeTx) => Promise<T>): Promise<T>;
}

/** Better Auth 的表不在我們的型別裡，用 SQL 查（跟 lib/members-page/roster.ts 相同做法） */
export function dbPurgeStore(db: Kysely<Database>): PurgeStore {
  const ops = (t: Kysely<Database>): PurgeTx => ({
    async findMember(email) {
      const row = await t
        .selectFrom("club_member")
        .select(["club_id", "role"])
        .where("email", "=", email.trim().toLowerCase())
        .executeTakeFirst();
      return row ? { clubId: row.club_id, role: row.role } : null;
    },
    async lockClub(clubId) {
      const row = await t.selectFrom("club").select(["name", "spreadsheet_id"]).where("id", "=", clubId).forUpdate().executeTakeFirst();
      return row ? { name: row.name, spreadsheetId: row.spreadsheet_id } : null;
    },
    async countOtherMembers(clubId, email) {
      const row = await t
        .selectFrom("club_member")
        .select((eb) => eb.fn.countAll<string>().as("n"))
        .where("club_id", "=", clubId)
        .where("email", "<>", email.trim().toLowerCase())
        .executeTakeFirstOrThrow();
      return Number(row.n);
    },
    async memberUserIds(clubId) {
      const result = await sql<{ id: string }>`
        select u.id from "user" u
        join club_member m on m.email = lower(u.email)
        where m.club_id = ${clubId}
      `.execute(t);
      return result.rows.map((r) => r.id);
    },
    async readEncryptedToken(clubId) {
      const row = await t
        .selectFrom("club_connection")
        .select("encrypted_refresh_token")
        .where("club_id", "=", clubId)
        .where("revoked_at", "is", null)
        .executeTakeFirst();
      return row?.encrypted_refresh_token ?? null;
    },
    async deleteProfiles(userIds) {
      if (userIds.length === 0) return;
      await t.deleteFrom("user_profile").where("user_id", "in", userIds).execute();
    },
    async deleteClub(clubId) {
      await t.deleteFrom("club").where("id", "=", clubId).execute();
    },
    async sweepOptionalTables(clubId) {
      for (const table of OPTIONAL_CLUB_TABLES) {
        const exists = await sql<{ present: boolean }>`select to_regclass(${`public.${table}`}) is not null as present`.execute(t);
        if (!exists.rows[0]?.present) continue;
        await sql`delete from ${sql.table(table)} where club_id = ${clubId}`.execute(t);
      }
    },
    async deleteMember(clubId, email) {
      await t.deleteFrom("club_member").where("club_id", "=", clubId).where("email", "=", email.trim().toLowerCase()).execute();
    },
    async deleteAuthUser(userId) {
      await sql`delete from "session" where "userId" = ${userId}`.execute(t);
      await sql`delete from "account" where "userId" = ${userId}`.execute(t);
      await sql`delete from "user" where "id" = ${userId}`.execute(t);
    },
  });
  return {
    transaction: (run) => db.transaction().execute((t) => run(ops(t))),
  };
}

// ───────────────────────── 服務 ─────────────────────────

export type PurgeRefusal =
  | "not_member" // 不在任何社團名單上（重設社團時）
  | "not_pr_lead" // 組員不能重設社團
  | "confirm_mismatch" // 輸入的社團名稱／Email 不對
  | "lead_has_members"; // 公關長還有其他成員，不能直接刪自己的帳號

export type PurgeResult =
  | { ok: true; kind: "club_reset" | "member_account_deleted" | "lead_account_deleted" | "account_deleted" }
  | { ok: false; reason: PurgeRefusal };

const MESSAGES: Record<PurgeRefusal, string> = {
  not_member: "你目前不在任何社團的成員名單上，沒有可以重設的社團。",
  not_pr_lead: "只有公關長可以重設社團。",
  confirm_mismatch: "輸入的內容不一致，請重新輸入後再試。",
  lead_has_members: "社團還有其他成員，不能直接刪除公關長的帳號。請先到「成員與權限」移除其他成員，或改用「重設社團」刪除整個社團的資料。",
};

export function purgeRefusalMessage(reason: PurgeRefusal): string {
  return MESSAGES[reason];
}

/** 撤銷 token、搬試算表的固定記錄代碼（不含 token、Email、社團名稱） */
export type PurgeLogCode = "club_token_revoke_failed" | "club_sheet_trash_failed";

export interface PurgeDeps {
  store: PurgeStore;
  /** 撤銷社團 refresh token（解密＋呼叫 Google revoke）。回傳 false 或拋錯都只記錄，不影響結果 */
  revokeClubToken: (input: { clubId: string; encryptedToken: string }) => Promise<boolean>;
  /** 把系統建立的試算表移到垃圾桶（使用者有勾選才呼叫）。沒有提供就不做 */
  trashSpreadsheet?: (input: { clubId: string; encryptedToken: string; spreadsheetId: string }) => Promise<boolean>;
  log: (code: PurgeLogCode) => void;
}

export interface Actor {
  /** Better Auth user id（來自已驗證的 session） */
  id: string;
  email: string;
}

interface ClubPurged {
  clubId: string;
  encryptedToken: string | null;
  spreadsheetId: string | null;
}

/** 交易內：刪掉整個社團（含所有成員的個人資料）。呼叫前要先確認權限。 */
async function purgeClubInTx(tx: PurgeTx, clubId: string, spreadsheetId: string | null, extraUserIds: string[]): Promise<ClubPurged> {
  const encryptedToken = await tx.readEncryptedToken(clubId);
  const userIds = [...new Set([...(await tx.memberUserIds(clubId)), ...extraUserIds])];
  await tx.deleteProfiles(userIds);
  await tx.deleteClub(clubId);
  await tx.sweepOptionalTables(clubId);
  return { clubId, encryptedToken, spreadsheetId };
}

/** 交易成功後：搬試算表（有勾才做）→ 撤銷 token。都是盡力而為。 */
async function afterCommit(deps: PurgeDeps, purged: ClubPurged, trash: boolean): Promise<void> {
  const { clubId, encryptedToken, spreadsheetId } = purged;
  if (!encryptedToken) return;
  if (trash && spreadsheetId && deps.trashSpreadsheet) {
    try {
      if (!(await deps.trashSpreadsheet({ clubId, encryptedToken, spreadsheetId }))) deps.log("club_sheet_trash_failed");
    } catch {
      deps.log("club_sheet_trash_failed");
    }
  }
  try {
    if (!(await deps.revokeClubToken({ clubId, encryptedToken }))) deps.log("club_token_revoke_failed");
  } catch {
    deps.log("club_token_revoke_failed");
  }
}

const same = (a: string, b: string) => a.trim() === b.trim();
const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** 重設社團（只有公關長）。confirmName 要跟社團名稱一模一樣。 */
export async function resetClub(
  deps: PurgeDeps,
  actor: Actor,
  input: { confirmName: string; trashSpreadsheet?: boolean },
): Promise<PurgeResult> {
  const outcome = await deps.store.transaction(async (tx): Promise<PurgeResult | ClubPurged> => {
    const member = await tx.findMember(actor.email);
    if (!member) return { ok: false, reason: "not_member" };
    if (member.role !== "pr_lead") return { ok: false, reason: "not_pr_lead" };
    const club = await tx.lockClub(member.clubId);
    if (!club) return { ok: false, reason: "not_member" };
    if (!same(input.confirmName, club.name)) return { ok: false, reason: "confirm_mismatch" };
    return purgeClubInTx(tx, member.clubId, club.spreadsheetId, [actor.id]);
  });
  if ("ok" in outcome) return outcome;
  await afterCommit(deps, outcome, Boolean(input.trashSpreadsheet));
  return { ok: true, kind: "club_reset" };
}

/** 刪除自己的帳號（所有人）。confirmEmail 要跟自己的 Email 相同（不分大小寫）。 */
export async function deleteOwnAccount(
  deps: PurgeDeps,
  actor: Actor,
  input: { confirmEmail: string; trashSpreadsheet?: boolean },
): Promise<PurgeResult> {
  if (!sameEmail(input.confirmEmail, actor.email)) return { ok: false, reason: "confirm_mismatch" };
  const box: { purged?: ClubPurged } = {};
  const result = await deps.store.transaction(async (tx): Promise<PurgeResult> => {
    const member = await tx.findMember(actor.email);
    if (!member) {
      await tx.deleteProfiles([actor.id]);
      await tx.deleteAuthUser(actor.id);
      return { ok: true, kind: "account_deleted" };
    }
    if (member.role === "member") {
      await tx.deleteMember(member.clubId, actor.email);
      await tx.deleteProfiles([actor.id]);
      await tx.deleteAuthUser(actor.id);
      return { ok: true, kind: "member_account_deleted" };
    }
    // 公關長：鎖住社團後再數一次成員，避免同時有人被加進來
    const club = await tx.lockClub(member.clubId);
    if (!club) return { ok: false, reason: "not_member" };
    if ((await tx.countOtherMembers(member.clubId, actor.email)) > 0) return { ok: false, reason: "lead_has_members" };
    box.purged = await purgeClubInTx(tx, member.clubId, club.spreadsheetId, [actor.id]);
    await tx.deleteAuthUser(actor.id);
    return { ok: true, kind: "lead_account_deleted" };
  });
  if (result.ok && box.purged) await afterCommit(deps, box.purged, Boolean(input.trashSpreadsheet));
  return result;
}

/** 公關長刪帳號前，畫面上先告訴他會發生什麼（真正的判斷仍在 deleteOwnAccount 的交易裡） */
export function accountDeletionMode(role: MemberRole | null, otherMembers: number): "member" | "lead_blocked" | "lead_alone" | "no_club" {
  if (!role) return "no_club";
  if (role === "member") return "member";
  return otherMembers > 0 ? "lead_blocked" : "lead_alone";
}
