import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState, IconSettings, PageBody, PageHeader, SectionLabel } from "@/components/ui";
import { PageSkeleton } from "@/components/ui/skeleton";
import { loadDangerZone } from "@/lib/account/deps";
import { accountDeletionMode } from "@/lib/account/purge";

import { requireRole } from "../require-role";
import { DangerZone } from "./danger-zone";

export const metadata: Metadata = { title: "設定", robots: { index: false } };

// 設定（12/15 M11）：公關長看得到社團 AI 金鑰與「重設社團」；所有人都看得到「刪除我的帳號」。
async function Gate() {
  const user = await requireRole("member");
  const summary = await loadDangerZone(user.clubId, user.email);
  return (
    <>
      <PageHeader title="設定" />
      <PageBody width="narrow" className="flex flex-col gap-6">
        {user.role === "pr_lead" && (
          <div className="flex flex-col gap-2">
            <SectionLabel>社團</SectionLabel>
            <div className="rounded-card border border-border bg-canvas">
              <EmptyState
                icon={<IconSettings />}
                title="社團 AI 金鑰"
                description="目前系統使用預設的 AI 金鑰，社團不需要另外設定（D-035）。"
              />
            </div>
          </div>
        )}
        <DangerZone
          role={user.role}
          email={user.email}
          clubName={summary.clubName}
          canTrashSpreadsheet={summary.hasSpreadsheet && summary.connectionActive}
          accountMode={accountDeletionMode(user.role, summary.otherMembers)}
        />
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
