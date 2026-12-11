import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "成員與權限", robots: { index: false } };

async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="成員與權限" description="之後會在這裡邀請組員，以及開放組員寄信、新增廠商的總開關（D-034，預設關）。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-[#5B6470]">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
