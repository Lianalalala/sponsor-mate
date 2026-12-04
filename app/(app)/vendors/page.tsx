import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "廠商", robots: { index: false } };

async function Gate() {
  await requireRole("member");
  return <ComingSoon title="廠商" description="之後會在這裡看廠商資料；公關長可以先選活動，再把廠商分配給組員。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-[#5B6470]">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
