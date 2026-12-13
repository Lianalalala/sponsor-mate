import { headers } from "next/headers";
import Link from "next/link";
import { connection } from "next/server";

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
    return <p className="mt-6" role="status">登入功能尚未設定完成，請聯絡專案開發者確認正式環境設定。（AUTH_NOT_CONFIGURED）</p>;
  }

  const requestHeaders = await headers();
  let user;
  try { user = await getCurrentUser(requestHeaders); }
  catch { return <p className="mt-6" role="alert">暫時無法確認登入狀態，請稍後重新載入或聯絡專案開發者。（AUTH_SERVICE_UNAVAILABLE）</p>; }

  if (!user) {
    return (
      <div className="mt-6">
        {error && (
          <p role="alert" className="mb-4 border-l-4 border-[#B3261E] bg-white px-4 py-3">
            登入沒有完成，請再試一次。
          </p>
        )}
        <SignInButton callbackURL="/start" />
      </div>
    );
  }

  if (!user.role) {
    return (
      <div className="mt-6">
        <p>
          {user.email} 不在成員名單裡，請聯絡你們社團的公關長。如果你是公關長，可以到
          <Link href="/" className="text-[#0F5C73] underline">首頁</Link>連接社團帳號。
        </p>
        <SignOutButton />
      </div>
    );
  }

  return (
    <div className="mt-6">
      <p>
        已登入 {user.email}，角色是{ROLE_LABEL[user.role]}。
      </p>
      <Link
        href="/workspace"
        className="mt-4 inline-block rounded-md bg-[#0F5C73] px-5 py-2.5 font-medium text-white hover:bg-[#0B4A5D]"
      >
        進入社團資料工作區
      </Link>
      <div className="mt-2">
        <SignOutButton />
      </div>
    </div>
  );
}
