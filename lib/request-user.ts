// 頁面用的「目前登入者」：同一個 request 只查一次（M2）。只能在伺服器端 import。
// layout 的側邊欄、requireRole、頁面內容都呼叫 getRequestUser()，Session 與成員名單各查一次。
// API route 請繼續用 getCurrentUser(request.headers)（每次都查）。

import { headers } from "next/headers";
import { cache } from "react";

import { createRequestUserLoader, type CurrentUser } from "./current-member.ts";
import { measureQueries } from "./db/query-meter.ts";

/** React cache()：同一個 request 拿到同一個物件，當作這個 request 的識別 */
const requestScope = cache(() => ({}));
const loader = createRequestUserLoader();

async function load(): Promise<CurrentUser | null> {
  const requestHeaders = await headers();
  if (process.env.NODE_ENV === "production") return loader(requestScope(), requestHeaders);
  // 開發模式：印出權限檢查的耗時與查詢次數（不印 email、token、cookie）
  const { result, queries, ms } = await measureQueries(() => loader(requestScope(), requestHeaders));
  console.info(`[權限檢查] ${ms}ms・資料庫查詢 ${queries} 次・${result?.role ?? "未登入或無權限"}`);
  return result;
}

export const getRequestUser = cache(load);
