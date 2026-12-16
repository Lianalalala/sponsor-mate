import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import { redirect } from "next/navigation";

import { loadOnboarding } from "@/lib/onboarding/current";
import { InviteForm } from "./invite-form";

export const metadata = { title: "邀請組員｜最強一人公關部" };

// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function InviteStep() {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <InviteStepContent />
    </Suspense>
  );
}

async function InviteStepContent() {
  const { user, panel } = await loadOnboarding();
  if (!user) redirect("/onboarding");
  if (user.role !== "pr_lead") redirect("/start");
  if (panel?.kind !== "ready") redirect("/onboarding/database");
  return <InviteForm />;
}
