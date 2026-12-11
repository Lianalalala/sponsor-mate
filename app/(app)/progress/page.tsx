import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "組員進度", robots: { index: false } };

async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="組員進度" description="之後會在這裡看每位組員負責的廠商和聯絡進度。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
