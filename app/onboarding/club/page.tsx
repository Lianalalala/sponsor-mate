import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import { redirect } from "next/navigation";

import { connectNotice } from "@/lib/club-connect/messages";
import { loadOnboarding } from "@/lib/onboarding/current";
import { ClubForm } from "./club-form";

export const metadata = { title: "連接社團帳號｜最強一人公關部" };

// 表單送到既有的 /api/club/connect/start（D-029：先填社團名稱再授權），流程不變；
// Google 授權完直接導回 /start?connect=ok，再帶到「確認社團資料」；失敗則回到這一頁顯示原因（F3：不經過「/」）。
// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function ClubStep(props: PageProps<"/onboarding/club">) {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <ClubStepContent {...props} />
    </Suspense>
  );
}

async function ClubStepContent(props: PageProps<"/onboarding/club">) {
  const [{ user, profile }, params] = await Promise.all([loadOnboarding(), props.searchParams]);
  if (!user) redirect("/onboarding");
  if (!profile) redirect("/onboarding/profile");
  if (user.role) redirect("/start");
  const notice = connectNotice(params);
  return <ClubForm email={user.email} notice={notice} userName={profile.displayName} />;
}
