// 判斷 DATABASE_URL 連的是哪個 Neon endpoint（12/16）。
// 開發用的 Neon branch 換過，endpoint 會跟著變，所以不把 endpoint 寫死在程式裡：
// 在 .env.local 設 DEV_DB_ENDPOINT=ep-xxxx（只放 endpoint 名稱，不放密碼），腳本拿來比對。

/** 從連線字串取出 Neon endpoint 名稱（ep-xxxx，去掉 -pooler）；不是 Neon 或看不懂時回 null。 */
export function neonEndpointOf(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const first = host.split(".")[0] ?? "";
  if (!first.startsWith("ep-")) return null;
  return first.replace(/-pooler$/, "");
}

export type DevEndpointCheck =
  | { ok: true; endpoint: string }
  | { ok: false; reason: "no_hint" | "not_neon" | "mismatch"; endpoint: string | null };

/** DATABASE_URL 是否就是 DEV_DB_ENDPOINT 指定的開發 branch。 */
export function checkDevEndpoint(url: string, hint: string | undefined): DevEndpointCheck {
  const endpoint = neonEndpointOf(url);
  const want = hint?.trim().replace(/-pooler$/, "");
  if (!want) return { ok: false, reason: "no_hint", endpoint };
  if (!endpoint) return { ok: false, reason: "not_neon", endpoint };
  if (endpoint !== want) return { ok: false, reason: "mismatch", endpoint };
  return { ok: true, endpoint };
}

export const DEV_ENDPOINT_MESSAGES: Record<"no_hint" | "not_neon" | "mismatch", string> = {
  no_hint: "還沒設定 DEV_DB_ENDPOINT。請在 .env.local 加一行 DEV_DB_ENDPOINT=ep-xxxx（開發用 Neon branch 的 endpoint 名稱）。",
  not_neon: "DATABASE_URL 看起來不是 Neon 的連線字串，停止。",
  mismatch: "DATABASE_URL 連的不是 DEV_DB_ENDPOINT 指定的開發 branch，停止。請確認沒有連到正式環境的 main。",
};
