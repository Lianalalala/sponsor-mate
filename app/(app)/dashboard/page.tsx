import type { Metadata } from "next";
import { Suspense } from "react";

import { leadPageData } from "@/lib/lead-page/mock-data";

import { requireRole } from "../require-role";
import LeadWorkspace from "./lead-workspace";

export const metadata: Metadata = { title: "首頁", robots: { index: false } };

// 公關長首頁（D-034）：只有公關長能進，組員會被帶回 /work。
async function Gate() {
  await requireRole("pr_lead");
  // 目前用假資料；之後換成依登入者的社團讀 Neon／社團 Drive。
  return <LeadWorkspace data={leadPageData} />;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-[#5B6470]">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
