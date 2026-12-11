// 純設定診斷：只回傳名稱、布林與固定代碼，絕不回傳環境變數值／主機／憑證。
export const AUTH_REQUIRED_ENV = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "DATABASE_URL"] as const;
type Env = Record<string, string | undefined>;

export function inspectAuthEnvironment(env: Env, expectedOrigin?: string) {
  const variables = AUTH_REQUIRED_ENV.map(name => ({ name, present: Boolean(env[name]?.trim()) }));
  let originValid = false, originMatches: boolean | null = null, databaseUrlValid = false;
  try {
    const url = new URL(env.BETTER_AUTH_URL ?? "");
    originValid = ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
    if (expectedOrigin) originMatches = originValid && url.origin === new URL(expectedOrigin).origin;
  } catch { /* 只保留固定狀態，不保留輸入或例外 */ }
  try { databaseUrlValid = ["postgres:", "postgresql:"].includes(new URL(env.DATABASE_URL ?? "").protocol); } catch { /* 同上 */ }
  return {
    scope: "current_process_only" as const,
    configured: variables.every(v => v.present),
    variables,
    checks: { originValid, originMatches, databaseUrlValid, secretLengthRecommended: (env.BETTER_AUTH_SECRET?.length ?? 0) >= 32 },
  };
}

export const AUTH_TABLES = ["user", "session", "account", "verification"] as const;
/** metadata 必須來自 readonly introspection，不讀取使用者／Session 的資料列。 */
export function inspectAuthTables(tables: readonly string[]) {
  const result = AUTH_TABLES.map(name => ({ name, present: tables.includes(name) }));
  return { status: result.every(t => t.present) ? "tables_present" as const : "missing_tables" as const, tables: result };
}
