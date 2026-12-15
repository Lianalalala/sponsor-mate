import { Suspense } from "react";

import { ButtonLink, Callout, IconArrowRight, IconTasks, PageBody, PageHeader } from "@/components/ui";

import { requireRole } from "../require-role";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata = { title: "我的工作", robots: { index: false } };
async function Work() {
  await requireRole("member");
  return (
    <>
      <PageHeader title="我的工作" icon={<IconTasks />} />
      <PageBody width="narrow" className="space-y-4">
        <p className="text-body text-text-muted">先從社團資料工作區查看廠商、活動與往來進度。</p>
        <ButtonLink href="/workspace/records" variant="primary" icon={<IconArrowRight />}>查看正式往來紀錄</ButtonLink>
        <Callout tone="info">個人分配、草稿送審與寄信尚未開放。此頁不會寄出、核准、解除待確認或保存任務。</Callout>
      </PageBody>
    </>
  );
}
export default function WorkPage() { return <Suspense fallback={<PageSkeleton variant="list" title="我的工作" />}><Work /></Suspense>; }
