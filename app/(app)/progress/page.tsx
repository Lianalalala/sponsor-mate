import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";
import { IconMembers } from "@/components/ui";

import { requireRole } from "../require-role";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "組員進度", robots: { index: false } };

async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="組員進度" icon={<IconMembers />} description="每位組員負責的廠商和聯絡進度會列在這裡。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" title="進度" />}>
      <Gate />
    </Suspense>
  );
}
