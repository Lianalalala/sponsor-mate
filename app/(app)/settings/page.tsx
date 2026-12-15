import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState, IconSettings, PageBody, PageHeader } from "@/components/ui";

import { requireRole } from "../require-role";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "設定", robots: { index: false } };

// 12/12 介面改版：側邊欄先放入口；社團 AI 金鑰設定（D-035）尚未開放
async function Gate() {
  await requireRole("pr_lead");
  return (
    <>
      <PageHeader title="設定" />
      <PageBody>
        <div className="rounded-card border border-border bg-canvas">
          <EmptyState
            icon={<IconSettings />}
            title="社團 AI 金鑰"
            description="目前系統使用預設的 AI 金鑰，社團不需要另外設定（D-035）。"
          />
        </div>
      </PageBody>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="form" title="設定" />}>
      <Gate />
    </Suspense>
  );
}
