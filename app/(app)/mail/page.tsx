import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "邀約信", robots: { index: false } };

// 12/12 介面改版：側邊欄先放入口，內容在之後的步驟做
async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="邀約信" description="之後會在這裡看所有活動的邀約信和寄送狀態。目前請從「活動 → 邀約信」寫信、核准和寄出。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
