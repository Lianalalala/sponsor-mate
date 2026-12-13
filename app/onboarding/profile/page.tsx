import { redirect } from "next/navigation";

import { loadOnboarding } from "@/lib/onboarding/current";
import { ProfileForm } from "./profile-form";

export const metadata = { title: "個人資料｜最強一人公關部" };

export default async function ProfileStep() {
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
