// 連接社團帳號、建立資料庫完成後要導去哪裡（F3，12/16）。純函式，伺服器端與 proxy 共用。
//
// 以前一律導回「/」再由 Landing 頁轉去 /start，畫面會先閃一下 Landing。
// 現在直接導到對應的 onboarding 步驟：
//   連接失敗      → /onboarding/club?connect_error=<代碼>（同一頁顯示原因、可以重試）
//   連接成功      → /start?connect=ok（還要看資料庫狀態才知道下一步，交給 /start 判斷）
//   建立資料庫結果 → /onboarding/database?sheet=<狀態> 或 ?sheet_error=<代碼>
// 舊網址「/?connect=…」「/?sheet=…」（例如瀏覽器書籤、還在半路的 OAuth）由 proxy.ts 在渲染前用 legacyResultPath 轉過去。
// 網址只帶固定代碼，不放 token、email、試算表 ID。

export type ConnectOutcome = { ok: true } | { error: string };
export type ProvisionOutcome = { status: string } | { error: string };

export function connectResultPath(result: ConnectOutcome): string {
  if ("ok" in result) return "/start?connect=ok";
  return `/onboarding/club?${new URLSearchParams({ connect_error: result.error })}`;
}

export function provisionResultPath(outcome: ProvisionOutcome): string {
  const query: Record<string, string> = "status" in outcome ? { sheet: outcome.status } : { sheet_error: outcome.error };
  return `/onboarding/database?${new URLSearchParams(query)}`;
}

/** 舊網址「/?connect=ok」等：回傳新的導向路徑；不是舊結果網址就回傳 null（照常顯示 Landing） */
export function legacyResultPath(pathname: string, params: URLSearchParams): string | null {
  if (pathname !== "/") return null;
  const connectError = params.get("connect_error");
  if (connectError) return connectResultPath({ error: connectError });
  const sheet = params.get("sheet");
  if (sheet) return provisionResultPath({ status: sheet });
  const sheetError = params.get("sheet_error");
  if (sheetError) return provisionResultPath({ error: sheetError });
  if (params.has("connect")) return params.get("connect") === "ok" ? connectResultPath({ ok: true }) : "/start";
  return null;
}
