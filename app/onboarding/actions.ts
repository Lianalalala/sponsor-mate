"use server";

// onboarding 的表單送出。每個動作都重新讀已驗證的 Session，不採用前端送來的 user id 或 clubId。

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/current-member";
import { getDb } from "@/lib/db";
import { parseInviteEmails } from "@/lib/onboarding/invite";
import { validateProfile } from "@/lib/onboarding/profile";
import { STEP_PATH } from "@/lib/onboarding/steps";
import { inviteMembers, markOnboardingDone, renameClub, saveProfile } from "@/lib/onboarding/store";

export type FormState = { error?: string; info?: string } | undefined;

async function requireUser() {
  const user = await getCurrentUser(await headers());
  if (!user) redirect(STEP_PATH.welcome);
  return user;
}

async function requireLead() {
  const user = await requireUser();
  if (user.role !== "pr_lead" || !user.clubId) redirect("/start");
  return { ...user, clubId: user.clubId };
}

export async function saveProfileAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const checked = validateProfile({
    displayName: form.get("displayName"),
    title: form.get("title"),
    cohort: form.get("cohort"),
  });
  if (!checked.ok) return { error: checked.message };
  await saveProfile(getDb(), user.id, checked.profile);
  redirect("/start");
}

export async function confirmClubAction(_prev: FormState, form: FormData): Promise<FormState> {
  const lead = await requireLead();
  const result = await renameClub(getDb(), lead, form.get("clubName"));
  if (!result.ok) return { error: result.message };
  redirect(STEP_PATH.database);
}

export async function inviteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const lead = await requireLead();
  const parsed = parseInviteEmails(form.getAll("email"), lead.email);
  if (!parsed.ok) return { error: parsed.message };
  const { skipped } = await inviteMembers(getDb(), lead, parsed.emails);
  await markOnboardingDone(getDb(), lead.id);
  if (skipped.length > 0) {
    // 已經在其他社團（或已在名單上）的人沒加進來；先帶到 dashboard，之後在成員頁處理
    redirect(`/dashboard?invite_skipped=${skipped.length}`);
  }
  redirect("/dashboard");
}

export async function finishOnboardingAction(): Promise<void> {
  const lead = await requireLead();
  await markOnboardingDone(getDb(), lead.id);
  redirect("/dashboard");
}
