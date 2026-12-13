import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentUser, type CurrentUser } from "@/lib/current-member";
import type { MemberRole } from "@/lib/members";
import { pageAccessFor, type PageNeed } from "@/lib/page-access";

/**
 * 每一頁在伺服器端自己檢查權限（不放在 layout：layout 換頁時不會重跑）。
 * 通過就回傳登入者；不通過直接導走，不會回傳。
 */
export async function requireRole(need: PageNeed): Promise<CurrentUser & { role: MemberRole }> {
  const user = await getCurrentUser(await headers());
  const access = pageAccessFor(user?.role, need);
  if (!access.allowed) redirect(access.redirectTo);
  return user as CurrentUser & { role: MemberRole };
}
