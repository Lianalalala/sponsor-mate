import { redirect } from "next/navigation";

import { connectNotice } from "@/lib/club-connect/messages";
import { loadOnboarding } from "@/lib/onboarding/current";
import { ClubForm } from "./club-form";

export const metadata = { title: "連接社團帳號｜最強一人公關部" };

// 表單送到既有的 /api/club/connect/start（D-029：先填社團名稱再授權），流程不變；
// Google 授權完直接導回 /start?connect=ok，再帶到「確認社團資料」；失敗則回到這一頁顯示原因（F3：不經過「/」）。
export default async function ClubStep(props: PageProps<"/onboarding/club">) {
  const [{ user, profile }, params] = await Promise.all([loadOnboarding(), props.searchParams]);
  if (!user) redirect("/onboarding");
  if (!profile) redirect("/onboarding/profile");
  if (user.role) redirect("/start");
  const notice = connectNotice(params);
  return <ClubForm email={user.email} notice={notice} userName={profile.displayName} />;
}
