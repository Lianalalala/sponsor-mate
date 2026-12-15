import { redirect } from "next/navigation";

import type { CurrentUser } from "@/lib/current-member";
import type { MemberRole } from "@/lib/members";
import { pageAccessFor, type PageNeed } from "@/lib/page-access";
import { getRequestUser } from "@/lib/request-user";

/**
 * 每一頁在伺服器端自己檢查權限（不放在 layout：layout 換頁時不會重跑）。
 * 通過就回傳登入者；不通過直接導走，不會回傳。
 * 同一個 request 裡跟側邊欄共用同一次查詢（getRequestUser，M2）。
 */
export async function requireRole(need: PageNeed): Promise<CurrentUser & { role: MemberRole }> {
  const user = await getRequestUser();
  const access = pageAccessFor(user?.role, need);
  if (!access.allowed) redirect(access.redirectTo);
  return user as CurrentUser & { role: MemberRole };
}
