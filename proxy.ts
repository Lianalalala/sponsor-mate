import { NextResponse, type NextRequest } from "next/server";

import { proxyRedirect } from "@/lib/proxy-rules";

// Next 16 的 Proxy（以前叫 Middleware），規則在 lib/proxy-rules.ts：
// - 「/」只在網址帶舊的結果代碼（?connect=、?connect_error=、?sheet=、?sheet_error=）時轉去 onboarding，
//   在渲染前完成，Landing 頁不會先閃出來；一般的「/」直接放行。
// - 登入後頁面只做樂觀檢查：沒有 session cookie → /onboarding。
//   有 cookie 不等於有權限，頁面仍會用 requireRole 在伺服器端完整檢查（不能只看 cookie 放行）。
export function proxy(request: NextRequest) {
  const to = proxyRedirect(request.nextUrl, request.headers);
  return to ? NextResponse.redirect(new URL(to, request.url)) : NextResponse.next();
}

// matcher 必須是常數（Next 在 build 時靜態分析），所以四個舊結果代碼逐一寫出來。
export const config = {
  matcher: [
    // 「/」只有帶舊結果代碼時才進 proxy（has：網址有這個 query 參數）；跟 lib/onboarding/result-redirect.ts 的 legacyResultPath 一致
    { source: "/", has: [{ type: "query", key: "connect" }] },
    { source: "/", has: [{ type: "query", key: "connect_error" }] },
    { source: "/", has: [{ type: "query", key: "sheet" }] },
    { source: "/", has: [{ type: "query", key: "sheet_error" }] },
    "/dashboard/:path*", "/tasks/:path*", "/mail/:path*", "/activities/:path*", "/workspace/:path*", "/import/:path*", "/members/:path*", "/settings/:path*", "/work/:path*", "/progress/:path*",
  ],
};
