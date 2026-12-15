import type { Metadata } from "next";
import { Suspense } from "react";

import { IconHome, PageHeader } from "@/components/ui";
import { homeEmptyState, NO_EMPTY_STATE, type HomeEmptyState } from "@/lib/agent/home-empty";
import { readImportSkippedSafe } from "@/lib/agent/import-skipped";
import { getDb } from "@/lib/db";
import { listEvents, type Lead } from "@/lib/events/service";
import { loadVendors } from "@/lib/mail-drafts/service";
import { readProfile } from "@/lib/onboarding/store";

import { requireRole } from "../require-role";
import AgentPanel from "./agent-panel";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "首頁", robots: { index: false } };

// 首頁（12/12 改版）：打開就是跟 Agent 對話。側邊欄負責追蹤狀態與手動操作的入口。
function greetingFor(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", hour: "numeric", hourCycle: "h23" }).format(now));
  return hour < 5 ? "夜深了" : hour < 11 ? "早安" : hour < 14 ? "午安" : hour < 18 ? "午安" : "晚安";
}

/** 廠商名單、活動紀錄是不是空的（首頁空狀態入口）。讀不到就當作不知道，不顯示入口。不會 reject。 */
async function emptyStateFor(lead: Lead): Promise<HomeEmptyState> {
  const [vendors, events, importSkipped] = await Promise.all([
    loadVendors(lead).catch(() => null),
    listEvents(lead).catch(() => null),
    readImportSkippedSafe(getDb(), lead.clubId),
  ]);
  return vendors === null && events === null ? NO_EMPTY_STATE : homeEmptyState(vendors, events, importSkipped);
}

async function Home() {
  const user = await requireRole("member"); // M8：組員也用首頁 Agent
  const profile = await readProfile(getDb(), user.id).catch(() => null);
  const name = profile?.displayName || user.name || "";
  // 不 await：對話框先出來，空狀態入口讀完試算表再補上（AgentPanel 裡用 use() 讀）
  const emptyState = user.clubId && user.role === "pr_lead" ? emptyStateFor({ id: user.id, email: user.email, clubId: user.clubId }) : Promise.resolve(NO_EMPTY_STATE);
  return (
    <>
      <PageHeader title="首頁" icon={<IconHome />} />
      <AgentPanel greeting={`${greetingFor(new Date())}${name ? `，${name}` : ""}。今天要處理什麼？`} emptyState={emptyState} role={user.role} />
    </>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="chat" title="首頁" />}>
      <Home />
    </Suspense>
  );
}
