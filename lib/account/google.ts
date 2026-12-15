// 重設社團後對 Google 做的事（M11）：撤銷社團 refresh token、（使用者勾選時）把系統建立的試算表移到垃圾桶。
// 只能在伺服器端 import。fetcher、金鑰、OAuth client 都由呼叫端傳入，測試時用假的，不會連到真的 Google。
// 錯誤一律只回 true／false，不拋出也不記錄 token 或 Google 回應內容。

import { bindingFor, decryptSecret } from "../crypto/secret-box.ts";
import { refreshAccessToken, revokeToken } from "../club-connect/oauth.ts";

const ID = /^[A-Za-z0-9_-]+$/;

export interface GoogleCleanupConfig {
  key: Buffer;
  clientId: string;
  clientSecret: string;
  fetcher: typeof fetch;
}

function decrypt(config: GoogleCleanupConfig, clubId: string, encryptedToken: string): string | null {
  try {
    return decryptSecret(encryptedToken, config.key, bindingFor("club_refresh_token", clubId));
  } catch {
    return null;
  }
}

/** Google revoke endpoint：撤銷 refresh token（同時讓它換出的 access token 失效） */
export async function revokeClubRefreshToken(config: GoogleCleanupConfig, input: { clubId: string; encryptedToken: string }): Promise<boolean> {
  const refreshToken = decrypt(config, input.clubId, input.encryptedToken);
  if (!refreshToken) return false;
  return revokeToken(refreshToken, config.fetcher);
}

/**
 * 把系統建立的試算表移到垃圾桶（Drive files.update trashed=true）。
 * drive.file 權限只碰得到系統自己建立的檔案，社團其他檔案不受影響；放在垃圾桶 30 天內社團還能自己救回。
 */
export async function trashClubSpreadsheet(
  config: GoogleCleanupConfig,
  input: { clubId: string; encryptedToken: string; spreadsheetId: string },
): Promise<boolean> {
  if (!ID.test(input.spreadsheetId)) return false;
  const refreshToken = decrypt(config, input.clubId, input.encryptedToken);
  if (!refreshToken) return false;
  const access = await refreshAccessToken({ refreshToken, clientId: config.clientId, clientSecret: config.clientSecret }, config.fetcher);
  if (!access.ok) return false;
  try {
    const response = await config.fetcher(`https://www.googleapis.com/drive/v3/files/${input.spreadsheetId}?fields=id`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${access.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
