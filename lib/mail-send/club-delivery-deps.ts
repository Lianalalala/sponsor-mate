import "server-only";
import { getClubTokenProvider } from "../club-connect/deps.ts";
import { readClubSheetBinding } from "../sheets/connection-db.ts";

export interface ClubDeliveryDependencies {
  /** clubId 僅能來自可信 Store 的已授權 attempt／outbox，不是前端輸入。 */
  getAccessToken(clubId: string): Promise<string>;
  getSpreadsheetId(clubId: string): Promise<string | null>;
}

/** 普通內部接線函式，沒有 Route／Server Action；不另做 OAuth、Session 或 Neon SQL。 */
export function getClubDeliveryDependencies(): ClubDeliveryDependencies {
  return {
    async getAccessToken(clubId) {
      const provider = getClubTokenProvider();
      if (!provider) throw new Error("Club delivery unavailable");
      return provider.getAccessToken(clubId);
    },
    async getSpreadsheetId(clubId) {
      const binding = await readClubSheetBinding(clubId);
      if (!binding || binding.clubId !== clubId) throw new Error("Club delivery binding unavailable");
      return binding.spreadsheetId;
    },
  };
}
