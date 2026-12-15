// proxy.ts 的規則（純函式，有測試）：
// 1. 樂觀檢查（M2，P1）：沒有 session cookie 就直接導去 /onboarding，省掉一次頁面渲染。
//    只看 cookie「有沒有」，不代表有權限——真正的檢查仍在每一頁的 requireRole（伺服器端驗證 session＋成員名單）。
// 2. 舊結果網址（F3）：「/?connect=…」「/?sheet=…」在渲染前就轉去對應的 onboarding 步驟，不讓 Landing 頁先畫出來。

import { getSessionCookie } from "better-auth/cookies";

import { legacyResultPath } from "./onboarding/result-redirect.ts";

/** 要登入才能看的頁面（跟 app/(app)/ 底下的 route 一致） */
export const SIGNED_IN_PREFIXES = ["/dashboard", "/tasks", "/mail", "/activities", "/workspace", "/import", "/members", "/settings", "/work", "/progress"] as const;

export function needsSession(pathname: string): boolean {
  return SIGNED_IN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** 回傳要導去哪裡；null＝放行（交給頁面做完整檢查） */
export function optimisticRedirect(pathname: string, requestHeaders: Headers): string | null {
  if (!needsSession(pathname)) return null;
  return getSessionCookie(requestHeaders) ? null : "/onboarding";
}

/** proxy.ts 的進入點：先處理舊結果網址，再做樂觀檢查。null＝放行 */
export function proxyRedirect(url: URL, requestHeaders: Headers): string | null {
  return legacyResultPath(url.pathname, url.searchParams) ?? optimisticRedirect(url.pathname, requestHeaders);
}
