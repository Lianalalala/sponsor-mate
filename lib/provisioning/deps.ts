// 「建立資料庫」的正式接線：真的登入資訊、真的資料庫、真的社團 token、真的 Google。
// 只能在伺服器端 import（lib/sheets/index.ts 有 server-only）。

import { getClubTokenProvider, readClubConnectConfig } from "../club-connect/deps.ts";
import { getCurrentUser } from "../current-member.ts";
import { getDb, isDatabaseConfigured } from "../db/index.ts";
import { createClubSpreadsheet } from "../sheets/index.ts";
import type { ProvisionHttpDeps } from "./flow.ts";
import { dbProvisioningStore } from "./store.ts";

/** 設定不齊時回傳 null（首頁顯示「還沒設定好」） */
export function createProvisionDeps(): ProvisionHttpDeps | null {
  const config = readClubConnectConfig();
  if (!config || !isDatabaseConfigured()) return null;
  return {
    baseUrl: config.baseUrl,
    async getCurrentUser(headers) {
      const user = await getCurrentUser(headers);
      return user && { id: user.id, clubId: user.clubId, role: user.role };
    },
    createStore: (userId) => dbProvisioningStore(getDb(), userId),
    async getAccessToken(clubId) {
      // 核心已先確認操作者是這個社團的公關長，才會來拿 token
      const provider = getClubTokenProvider();
      if (!provider) throw new Error("社團連接還沒設定");
      return provider.getAccessToken(clubId);
    },
    createClubSpreadsheet,
  };
}
