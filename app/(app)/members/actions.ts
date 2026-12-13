"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { getCurrentUser } from "@/lib/current-member";
import { getDb } from "@/lib/db";
import { removeMember, setMembersCanSend } from "@/lib/members-page/roster";
import { parseInviteEmails } from "@/lib/onboarding/invite";
import { inviteMembers } from "@/lib/onboarding/store";

export type MembersFormState = { error?: string; info?: string } | undefined;

async function lead() {
  const user = await getCurrentUser(await headers());
  if (!user || user.role !== "pr_lead" || !user.clubId) return null;
  return { ...user, clubId: user.clubId };
}

export async function inviteFromMembersAction(_prev: MembersFormState, form: FormData): Promise<MembersFormState> {
  const me = await lead();
  if (!me) return { error: "只有公關長可以邀請組員" };
  const parsed = parseInviteEmails(form.getAll("email"), me.email);
  if (!parsed.ok) return { error: parsed.message };
  const { added, skipped } = await inviteMembers(getDb(), me, parsed.emails);
  revalidatePath("/members");
  if (skipped.length > 0) {
    return { info: `已加入 ${added.length} 位。${skipped.join("、")} 已經在名單上或屬於其他社團，沒有加入（一人只能屬於一個社團，D-028）。` };
  }
  return { info: `已加入 ${added.length} 位，請用 LINE 通知他們用這個 Email 登入。` };
}

export async function removeMemberAction(form: FormData): Promise<void> {
  const me = await lead();
  if (!me) return;
  const email = form.get("email");
  if (typeof email !== "string") return;
  await removeMember(getDb(), me.clubId, email);
  revalidatePath("/members");
}

export async function setMembersCanSendAction(form: FormData): Promise<void> {
  const me = await lead();
  if (!me) return;
  await setMembersCanSend(getDb(), me.clubId, form.get("value") === "on");
  revalidatePath("/members");
}
