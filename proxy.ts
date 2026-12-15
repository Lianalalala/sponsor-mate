import { NextResponse, type NextRequest } from "next/server";

import { optimisticRedirect } from "@/lib/proxy-rules";

// Next 16 的 Proxy（以前叫 Middleware）。只做樂觀檢查：沒有 session cookie → /onboarding。
// 有 cookie 不等於有權限，頁面仍會用 requireRole 在伺服器端完整檢查（不能只看 cookie 放行）。
export function proxy(request: NextRequest) {
  const to = optimisticRedirect(request.nextUrl.pathname, request.headers);
  return to ? NextResponse.redirect(new URL(to, request.url)) : NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/tasks/:path*", "/mail/:path*", "/activities/:path*", "/workspace/:path*", "/import/:path*", "/members/:path*", "/settings/:path*", "/work/:path*", "/progress/:path*"],
};
