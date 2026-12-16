import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import { redirect } from "next/navigation";

import { loadOnboarding } from "@/lib/onboarding/current";
import { ProfileForm } from "./profile-form";

export const metadata = { title: "個人資料｜最強一人公關部" };

// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function ProfileStep() {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <ProfileStepContent />
    </Suspense>
  );
}

async function ProfileStepContent() {
  const { user, profile } = await loadOnboarding();
  if (!user) redirect("/onboarding");
  return (
    <ProfileForm
      email={user.email}
      initial={{
        displayName: profile?.displayName ?? user.name ?? "",
        title: profile?.title ?? (user.role === "pr_lead" ? "公關長" : ""),
        cohort: profile?.cohort ?? "",
      }}
    />
  );
}
