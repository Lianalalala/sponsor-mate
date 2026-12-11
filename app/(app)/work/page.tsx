import type { Metadata } from "next";
import { Suspense } from "react";

import { memberPageData } from "@/lib/member-page/mock-data";

import { requireRole } from "../require-role";
import MemberWorkspace from "./member-workspace";

export const metadata: Metadata = {
  title: "我的工作",
  robots: { index: false },
};

// 組員頁（D-034）：組員和公關長都看得到；
// 沒登入、或登入了但不在成員名單一律導回首頁（requireRole 在伺服器端檢查）。
async function WorkGate() {
  const user = await requireRole("member");

  // 目前用假資料；之後換成依 user 的社團讀真資料。
  const data = memberPageData;
  // 公關長本來就能寄；組員要看公關長有沒有打開總開關（D-034）。
  const canSend = user.role === "pr_lead" || data.memberCanSend;

  return <MemberWorkspace data={data} canSend={canSend} />;
}

export default function WorkPage() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-[#5B6470]">正在確認登入狀態…</p>}>
      <WorkGate />
    </Suspense>
  );
}
