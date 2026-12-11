import { redirect } from "next/navigation";

import { loadOnboarding } from "@/lib/onboarding/current";
import { InviteForm } from "./invite-form";

export const metadata = { title: "邀請組員｜最強一人公關部" };

export default async function InviteStep() {
  const { user, panel } = await loadOnboarding();
  if (!user) redirect("/onboarding");
  if (user.role !== "pr_lead") redirect("/start");
  if (panel?.kind !== "ready") redirect("/onboarding/database");
  return <InviteForm />;
}
