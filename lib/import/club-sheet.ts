// 匯入用的社團試算表：依登入的公關長找出社團綁定的試算表，用社團 OAuth 讀寫。只能在伺服器端 import。
//
// 試算表 ID 一律從資料庫的 club.spreadsheet_id 查，不接受前端指定；token 用社團帳號的，不用個人登入的。

import { getClubTokenProvider } from "../club-connect/deps.ts";
import { retryOnExpiredToken } from "../club-connect/fresh-token.ts";
import type { CurrentUser } from "../current-member.ts";
import { getDb } from "../db/index.ts";
import { createSheetsClient } from "../sheets/index.ts";

export type ClubSheetsClient = ReturnType<typeof createSheetsClient>;

export type ClubSheetResult =
  | { status: "ok"; client: ClubSheetsClient; spreadsheetId: string }
  | { status: "no_spreadsheet" | "not_configured" };

/** 呼叫端要先確認 user 是這個社團的公關長（checkImportAccess） */
export async function openClubSheet(user: CurrentUser & { clubId: string }): Promise<ClubSheetResult> {
  const club = await getDb()
    .selectFrom("club")
    .select("spreadsheet_id")
    .where("id", "=", user.clubId)
    .executeTakeFirst();
  const spreadsheetId = club?.spreadsheet_id;
  if (!spreadsheetId) return { status: "no_spreadsheet" };
  const provider = getClubTokenProvider();
  if (!provider) return { status: "not_configured" };
  // Google 回 401 時換新的 access token 重試一次（lib/club-connect/fresh-token.ts）
  const client = retryOnExpiredToken(user.clubId, createSheetsClient({
    spreadsheetId,
    getAccessToken: () => provider.getAccessToken(user.clubId),
  }));
  return { status: "ok", client, spreadsheetId };
}
