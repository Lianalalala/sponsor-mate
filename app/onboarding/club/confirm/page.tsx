import { redirect } from "next/navigation";

import { connectedClubSummary } from "@/lib/club-connect/complete";
import { getDb } from "@/lib/db";
import { loadOnboarding } from "@/lib/onboarding/current";
import { ConfirmForm } from "./confirm-form";

export const metadata = { title: "確認社團資料｜最強一人公關部" };

export default async function ConfirmStep() {
  const { user } = await loadOnboarding();
  if (!user) redirect("/onboarding");
  if (user.role !== "pr_lead" || !user.clubId) redirect("/start");
  const club = await connectedClubSummary(getDb(), user.clubId);
  if (!club) redirect("/onboarding/club");
  return <ConfirmForm name={club.name} googleEmail={club.googleEmail} />;
}
