import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "活動", robots: { index: false } };

async function Gate() {
  await requireRole("member");
  return <ComingSoon title="活動" description="之後會在這裡看各活動的資訊和贊助進度。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在確認登入狀態…</p>}>
      <Gate />
    </Suspense>
  );
}
