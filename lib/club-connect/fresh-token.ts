// Google 回 401（access token 被判定無效）時，丟掉記憶體裡暫存的 access token，用 refresh token 重換一張再試一次。
// 401 代表 Google 沒有處理這個請求，所以重試一次不會重複寫入；403（權限不足）不重試。
// 12/11 實際遇到：暫存的 access token 還沒到預計過期時間，Google 就回 401，結果一直用同一張被拒絕。

import { getClubTokenProvider } from "./deps.ts";

export function isExpiredToken(error: unknown): boolean {
  const e = error as { name?: string; code?: string; status?: number } | null;
  return !!e && (e.name === "SheetsError" || e.name === "DriveError") && e.code === "authorization" && e.status === 401;
}

/** 用社團的 access token 做事；遇到 401 換新 token 重試一次 */
export async function withClubToken<T>(clubId: string, run: (token: string) => Promise<T>): Promise<T> {
  const provider = getClubTokenProvider();
  if (!provider) throw new Error("club_token_not_configured");
  try {
    return await run(await provider.getAccessToken(clubId));
  } catch (error) {
    if (!isExpiredToken(error)) throw error;
    provider.forget(clubId);
    return run(await provider.getAccessToken(clubId));
  }
}

/** 包一個 Sheets client：每個方法遇到 401 就換新 token 重試一次 */
export function retryOnExpiredToken<C extends object>(clubId: string, client: C): C {
  const provider = getClubTokenProvider();
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        try {
          return await value.apply(target, args);
        } catch (error) {
          if (!isExpiredToken(error) || !provider) throw error;
          provider.forget(clubId);
          return value.apply(target, args);
        }
      };
    },
  });
}
