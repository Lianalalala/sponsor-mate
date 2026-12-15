import { headers } from "next/headers";
import Link from "next/link";
import { connection } from "next/server";

import { Callout, buttonClass } from "@/components/ui";
import { isAuthConfigured } from "@/lib/auth";
import { getCurrentUser } from "@/lib/current-member";
import { ROLE_LABEL } from "@/lib/members";

import { SignInButton, SignOutButton } from "./buttons";

export default async function LoginStatus({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { error } = await searchParams;
  // 設定與身分只在實際請求判斷，不能將 build 時缺設定的結果留在靜態 shell。
  await connection();

  if (!isAuthConfigured()) {
    return <Callout tone="error" className="mt-6">登入功能尚未設定完成，請聯絡專案開發者確認正式環境設定。（AUTH_NOT_CONFIGURED）</Callout>;
  }

  const requestHeaders = await headers();
  let user;
  try { user = await getCurrentUser(requestHeaders); }
  catch { return <Callout tone="error" className="mt-6">暫時無法確認登入狀態，請稍後重新載入或聯絡專案開發者。（AUTH_SERVICE_UNAVAILABLE）</Callout>; }

  if (!user) {
    return (
      <div className="mt-6">
        {error && (
          <Callout tone="error" className="mb-4">
            登入沒有完成，請再試一次。
          </Callout>
        )}
        <SignInButton callbackURL="/start" />
      </div>
    );
  }

  if (!user.role) {
    return (
      <div className="mt-6 text-body text-text">
        <p>
          {user.email} 不在成員名單裡，請聯絡你們社團的公關長。如果你是公關長，可以到
          <Link href="/" className="text-text underline underline-offset-2">首頁</Link>連接社團帳號。
        </p>
        <div className="mt-3">
          <SignOutButton />
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 text-body text-text">
      <p>
        已登入 {user.email}，角色是{ROLE_LABEL[user.role]}。
      </p>
      <Link
        href="/workspace"
        className={buttonClass("primary", "md", "mt-4 w-full")}
      >
        進入社團資料工作區
      </Link>
      <div className="mt-2">
        <SignOutButton />
      </div>
    </div>
  );
}
