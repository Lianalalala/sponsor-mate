import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "待辦", robots: { index: false } };

// 12/12 介面改版：側邊欄先放入口，內容在之後的步驟做
async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="待辦" description="之後會在這裡列出要處理的事：待核准的信、寄送結果待確認的信等。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
