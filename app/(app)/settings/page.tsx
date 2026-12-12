import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "設定", robots: { index: false } };

// 12/12 介面改版：側邊欄先放入口，內容在之後的步驟做
async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="設定" description="之後會在這裡設定社團的 AI 金鑰（D-035）。社團還沒填之前，系統暫用我們的金鑰。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
