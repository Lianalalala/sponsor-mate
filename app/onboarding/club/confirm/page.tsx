import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import { redirect } from "next/navigation";

import { connectedClubSummary } from "@/lib/club-connect/complete";
import { getDb } from "@/lib/db";
import { loadOnboarding } from "@/lib/onboarding/current";
import { ConfirmForm } from "./confirm-form";

export const metadata = { title: "確認社團資料｜最強一人公關部" };

// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function ConfirmStep() {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <ConfirmStepContent />
    </Suspense>
  );
}

async function ConfirmStepContent() {
  const { user } = await loadOnboarding();
  if (!user) redirect("/onboarding");
  if (user.role !== "pr_lead" || !user.clubId) redirect("/start");
  const club = await connectedClubSummary(getDb(), user.clubId);
  if (!club) redirect("/onboarding/club");
  return <ConfirmForm name={club.name} googleEmail={club.googleEmail} />;
}
