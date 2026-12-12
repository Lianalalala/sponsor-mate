// 頁面權限規則（D-034）：誰可以進哪一頁、進不去要導去哪裡。
// 純函式，方便測試；實際在頁面上呼叫的是 app/(app)/require-role.ts。

import type { MemberRole } from "./members.ts";

/** member：組員和公關長都能進；pr_lead：只有公關長 */
export type PageNeed = "member" | "pr_lead";

export type PageAccess = { allowed: true } | { allowed: false; redirectTo: "/" | "/work" };

export function pageAccessFor(role: MemberRole | null | undefined, need: PageNeed): PageAccess {
  // 沒登入、或不在成員名單：回首頁（首頁會請他登入或聯絡公關長）
  if (!role) return { allowed: false, redirectTo: "/" };
  // 組員打開公關長專用頁：帶回自己的「我的工作」
  if (need === "pr_lead" && role !== "pr_lead") return { allowed: false, redirectTo: "/work" };
  return { allowed: true };
}

/** 登入後的「首頁」：公關長是 dashboard，組員是我的工作 */
export function homePathFor(role: MemberRole): "/dashboard" | "/work" {
  return role === "pr_lead" ? "/dashboard" : "/work";
}
