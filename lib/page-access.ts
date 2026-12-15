// 頁面權限規則（D-034）：誰可以進哪一頁、進不去要導去哪裡。
// 純函式，方便測試；實際在頁面上呼叫的是 app/(app)/require-role.ts。

import type { MemberRole } from "./members.ts";

/** member：組員和公關長都能進；pr_lead：只有公關長 */
export type PageNeed = "member" | "pr_lead";

export type PageAccess = { allowed: true } | { allowed: false; redirectTo: "/" | "/dashboard" };

export function pageAccessFor(role: MemberRole | null | undefined, need: PageNeed): PageAccess {
  // 沒登入、或不在成員名單：回 Landing 頁（會請他登入或聯絡公關長）
  if (!role) return { allowed: false, redirectTo: "/" };
  // 組員打開公關長專用頁：帶回首頁（M8：組員也用首頁 Agent）
  if (need === "pr_lead" && role !== "pr_lead") return { allowed: false, redirectTo: "/dashboard" };
  return { allowed: true };
}

/** 登入後的「首頁」：M8 起兩種角色都是 /dashboard（跟 Agent 對話的那一頁） */
export function homePathFor(role: MemberRole): "/dashboard" {
  void role;
  return "/dashboard";
}
