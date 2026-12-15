import type { Metadata } from "next";
import { Suspense } from "react";

import ComingSoon from "@/components/coming-soon";
import { IconTasks } from "@/components/ui";

import { requireRole } from "../require-role";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "待辦", robots: { index: false } };

// 12/12 介面改版：側邊欄先放入口，內容在 M8 重做
async function Gate() {
  await requireRole("pr_lead");
  return <ComingSoon title="待辦" icon={<IconTasks />} description="待核准的信、寄送結果待確認的信等要處理的事，會集中列在這裡。" />;
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" title="待辦" />}>
      <Gate />
    </Suspense>
  );
}
