// 重設社團／刪除帳號會清掉的資料表（M11）。lib/__tests__/account-tables.test.ts 會拿 migration 的 SQL 檢查：
// 有新的表掛在社團底下卻沒列在這裡，測試就會失敗——新增資料表時請一起更新這份清單。

/**
 * 掛在社團底下、刪除 club 那一列時由外鍵「on delete cascade」連帶刪除的表（依 migration 順序）。
 * 寄信、匯入、建表作業的表都有「不能直接刪」的 trigger（mail_reject_direct_delete 等），
 * 但允許外鍵連帶刪除（pg_trigger_depth() >= 2）。所以這裡只刪 club 那一列，
 * 不對這些表下 DELETE，一般路徑的稽核保護完全不變。
 */
export const CLUB_CASCADE_TABLES = [
  "club_member",
  "club_connection",
  "spreadsheet_provisioning",
  "import_batch",
  "mail_draft",
  "mail_draft_revision",
  "mail_review_event",
  "mail_send_attempt",
  "mail_writeback_job",
  "mail_send_conflict",
  // B 線 M7（M13 合併後列入；也留在 OPTIONAL_CLUB_TABLES 做刪除後的再確認）
  "vendor_assignment",
] as const;

/**
 * 其他分支（M13 合併前）可能新增、也掛在社團底下的表。表不存在就跳過；
 * 存在時在刪除 club 之後再確認一次（應該已被連帶刪除，剩下的才直接刪）。
 * - vendor_assignment：B 線（廠商分配，有 club_id）
 */
export const OPTIONAL_CLUB_TABLES = ["vendor_assignment"] as const;

/** 以 Better Auth user id 為 key、不掛在社團底下的個人資料：刪帳號時刪，重設社團時刪掉該社團所有成員的這份資料 */
export const USER_PROFILE_TABLES = ["user_profile"] as const;

/** Better Auth 的表（由 Better Auth 管理）：刪除自己的帳號時刪。session、account 也會隨 user 連帶刪除，這裡仍明確刪一次。 */
export const AUTH_TABLES = ["session", "account", "user"] as const;

/**
 * 不會刪的東西（畫面與報告用）：
 * - 社團 Google 雲端硬碟裡的試算表、資料夾、企劃書：屬於社團的資料，預設不動。
 * - 其他成員的 Better Auth 登入帳號：重設社團只把他們移出社團，不刪他們的個人登入。
 * - 寄信紀錄裡的操作人 user id：刪除個人帳號時，社團的寄信／審核紀錄仍保留（只剩 id，不含姓名或 Email）。
 */
export const NOT_DELETED = ["club_drive_files", "other_members_login", "mail_audit_actor_ids"] as const;
