"use server";

import { cookies, headers } from "next/headers";

import { createPurgeDeps } from "@/lib/account/deps";
import { deleteOwnAccount, purgeRefusalMessage, resetClub } from "@/lib/account/purge";
import { getCurrentUser } from "@/lib/current-member";

// 設定頁「危險區域」（M11）。權限一律在伺服器端判斷：
// 登入者來自已驗證的 session；角色、社團、成員數在 lib/account/purge.ts 的交易裡再查一次。

export type DangerState = { error?: string; done?: "club_reset" | "account_deleted" } | undefined;

const GENERIC_ERROR = "刪除沒有完成，資料都還在。請稍後再試；一直失敗請聯絡開發者。";

/** 刪除帳號後，清掉這個瀏覽器的登入 cookie（Better Auth 的 session cookie 與 5 分鐘快取） */
async function clearAuthCookies() {
  const jar = await cookies();
  for (const c of jar.getAll()) {
    if (c.name.includes("better-auth.")) jar.delete(c.name);
  }
}

export async function resetClubAction(_prev: DangerState, form: FormData): Promise<DangerState> {
  const user = await getCurrentUser(await headers());
  if (!user) return { error: "請重新登入後再試。" };
  if (user.role !== "pr_lead") return { error: purgeRefusalMessage("not_pr_lead") };
  try {
    const result = await resetClub(createPurgeDeps(), { id: user.id, email: user.email }, {
      confirmName: String(form.get("confirm") ?? ""),
      trashSpreadsheet: form.get("trash") === "on",
    });
    if (!result.ok) return { error: purgeRefusalMessage(result.reason) };
    return { done: "club_reset" };
  } catch {
    console.warn("[帳號刪除] club_reset_failed");
    return { error: GENERIC_ERROR };
  }
}

export async function deleteAccountAction(_prev: DangerState, form: FormData): Promise<DangerState> {
  const user = await getCurrentUser(await headers());
  if (!user) return { error: "請重新登入後再試。" };
  try {
    const result = await deleteOwnAccount(createPurgeDeps(), { id: user.id, email: user.email }, {
      confirmEmail: String(form.get("confirm") ?? ""),
      trashSpreadsheet: form.get("trash") === "on",
    });
    if (!result.ok) return { error: purgeRefusalMessage(result.reason) };
    await clearAuthCookies();
    return { done: "account_deleted" };
  } catch {
    console.warn("[帳號刪除] account_delete_failed");
    return { error: GENERIC_ERROR };
  }
}
