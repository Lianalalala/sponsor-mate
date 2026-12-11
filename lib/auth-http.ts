// 共用正式 Route 的安全錯誤邊界；不建立 Auth、不讀環境或 Session，也不自動重試。
export type AuthFailureCode = "AUTH_NOT_CONFIGURED" | "AUTH_SERVICE_UNAVAILABLE";
export const AUTH_UNAVAILABLE_MESSAGE = "登入服務暫時無法使用，請稍後再試或聯絡專案開發者。";
export async function handleAuthHttp(request: Request, deps: {
  configured(): boolean;
  handle(request: Request): Promise<Response>;
  report?(code: AuthFailureCode): void;
}): Promise<Response> {
  const unavailable = (code: AuthFailureCode) => {
    try { deps.report?.(code); } catch { /* 錯誤紀錄不能影響安全回應 */ }
    return Response.json({ error: AUTH_UNAVAILABLE_MESSAGE, code }, { status: 503,
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" } });
  };
  try {
    if (!deps.configured()) return unavailable("AUTH_NOT_CONFIGURED");
    const response = await deps.handle(request);
    if (response.status >= 500) return unavailable("AUTH_SERVICE_UNAVAILABLE");
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    const vary = headers.get("Vary");
    if (!vary?.split(",").some(v => v.trim().toLowerCase() === "cookie")) headers.set("Vary", vary ? `${vary}, Cookie` : "Cookie");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch { return unavailable("AUTH_SERVICE_UNAVAILABLE"); }
}
