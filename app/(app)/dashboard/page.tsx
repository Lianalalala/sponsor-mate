import type { Metadata } from "next";
import { Suspense } from "react";

import { getDb } from "@/lib/db";
import { readProfile } from "@/lib/onboarding/store";

import { requireRole } from "../require-role";
import AgentPanel from "./agent-panel";

export const metadata: Metadata = { title: "首頁", robots: { index: false } };

// 首頁（12/12 改版）：打開就是跟 Agent 對話。側邊欄負責追蹤狀態與手動操作的入口。
function greetingFor(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", hour: "numeric", hourCycle: "h23" }).format(now));
  return hour < 5 ? "夜深了" : hour < 11 ? "早安" : hour < 14 ? "午安" : hour < 18 ? "午安" : "晚安";
}

async function Home() {
  const user = await requireRole("pr_lead");
  const profile = await readProfile(getDb(), user.id).catch(() => null);
  const name = profile?.displayName || user.name || "";
  return <AgentPanel greeting={`${greetingFor(new Date())}${name ? `，${name}` : ""}。今天要處理什麼？`} />;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<p role="status" className="px-8 py-6 text-ink-muted">正在確認登入狀態…</p>}>
      <Home />
    </Suspense>
  );
}
