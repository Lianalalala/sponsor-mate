import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import AppHeader from "@/components/app-header";
import { getCurrentUser } from "@/lib/current-member";
import { ROLE_LABEL } from "@/lib/members";
import { memberPageData } from "@/lib/member-page/mock-data";

import MemberWorkspace from "./member-workspace";

export const metadata: Metadata = {
  title: "我的工作",
  robots: { index: false },
};

// 組員頁（D-034）：只有組員和公關長看得到。
// 沒登入、或登入了但不在成員名單（role 是 null）一律導回首頁。
// 權限在伺服器端檢查，不只靠首頁隱藏入口。
async function WorkGate() {
  const user = await getCurrentUser(await headers());
  if (!user?.role) redirect("/");

  // 目前用假資料；之後換成依 user 的社團讀真資料。
  const data = memberPageData;
  // 公關長本來就能寄；組員要看公關長有沒有打開總開關（D-034）。
  const canSend = user.role === "pr_lead" || data.memberCanSend;

  return (
    <>
      <AppHeader
        active="work"
        clubName={data.clubName}
        userName={user.name || user.email}
        roleLabel={ROLE_LABEL[user.role]}
      />
      <MemberWorkspace data={data} canSend={canSend} />
    </>
  );
}

export default function WorkPage() {
  return (
    <div className="min-h-screen bg-[#F6F7F9] text-sm text-[#1B1F24]">
      <Suspense fallback={<p className="px-8 py-6 text-[#5B6470]">正在確認登入狀態…</p>}>
        <WorkGate />
      </Suspense>
    </div>
  );
}
