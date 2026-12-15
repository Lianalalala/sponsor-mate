// 重設社團／刪除帳號的正式接線：真的資料庫、真的 Google。只能在伺服器端 import。
// 記錄只印固定代碼，不印 token、Email、社團名稱。

import type { Kysely } from "kysely";

import { readClubConnectConfig } from "../club-connect/deps.ts";
import { getDb, type Database } from "../db/index.ts";
import { revokeClubRefreshToken, trashClubSpreadsheet, type GoogleCleanupConfig } from "./google.ts";
import { dbPurgeStore, type PurgeDeps } from "./purge.ts";

export function createPurgeDeps(): PurgeDeps {
  const config = readClubConnectConfig();
  const google: GoogleCleanupConfig | null = config
    ? { key: config.key, clientId: config.clientId, clientSecret: config.clientSecret, fetcher: (...args) => fetch(...args) }
    : null;
  return {
    store: dbPurgeStore(getDb()),
    revokeClubToken: async (input) => (google ? revokeClubRefreshToken(google, input) : false),
    trashSpreadsheet: async (input) => (google ? trashClubSpreadsheet(google, input) : false),
    log: (code) => console.warn(`[帳號刪除] ${code}`),
  };
}

export interface DangerZoneSummary {
  clubName: string | null;
  /** 系統建立的試算表；沒有就不顯示「移到垃圾桶」選項 */
  hasSpreadsheet: boolean;
  /** 社團 Google 帳號的授權目前有效（移到垃圾桶需要） */
  connectionActive: boolean;
  /** 除了自己以外的成員數 */
  otherMembers: number;
}

/** 設定頁「危險區域」顯示用。真正的權限與成員數判斷在 purge.ts 的交易裡再做一次。 */
export async function loadDangerZone(clubId: string | null, email: string, db: Kysely<Database> = getDb()): Promise<DangerZoneSummary> {
  if (!clubId) return { clubName: null, hasSpreadsheet: false, connectionActive: false, otherMembers: 0 };
  const [club, others, connection] = await Promise.all([
    db.selectFrom("club").select(["name", "spreadsheet_id"]).where("id", "=", clubId).executeTakeFirst(),
    db
      .selectFrom("club_member")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("club_id", "=", clubId)
      .where("email", "<>", email.trim().toLowerCase())
      .executeTakeFirstOrThrow(),
    db.selectFrom("club_connection").select("club_id").where("club_id", "=", clubId).where("revoked_at", "is", null).executeTakeFirst(),
  ]);
  return {
    clubName: club?.name ?? null,
    hasSpreadsheet: Boolean(club?.spreadsheet_id),
    connectionActive: Boolean(connection),
    otherMembers: Number(others.n),
  };
}
