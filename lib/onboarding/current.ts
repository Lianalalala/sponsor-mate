// onboarding 頁面共用：讀登入者、個人資料、社團資料庫狀態，算出下一步。只能在伺服器端 import。

import { headers } from "next/headers";

import { getCurrentUser, type CurrentUser } from "../current-member.ts";
import { getDb, isDatabaseConfigured } from "../db/index.ts";
import { dbProvisioningStore } from "../provisioning/store.ts";
import { spreadsheetPanel, type SpreadsheetPanel } from "../provisioning/messages.ts";
import { readProfile, type StoredProfile } from "./store.ts";
import { nextPath } from "./steps.ts";

export interface OnboardingContext {
  user: CurrentUser | null;
  profile: StoredProfile | null;
  /** 只有公關長才會讀；其他人是 null */
  panel: SpreadsheetPanel | null;
}

export async function loadOnboarding(): Promise<OnboardingContext> {
  const user = await getCurrentUser(await headers());
  if (!user || !isDatabaseConfigured()) return { user, profile: null, panel: null };
  const db = getDb();
  const [profile, panel] = await Promise.all([
    readProfile(db, user.id),
    user.role === "pr_lead" && user.clubId
      ? dbProvisioningStore(db, user.id)
          .readState(user.clubId)
          .then((state) => (state ? spreadsheetPanel(state) : { kind: "can_create" as const }))
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  return { user, profile, panel };
}

export function pathFor(ctx: OnboardingContext, justConnected = false): string {
  return nextPath({
    signedIn: ctx.user !== null,
    hasProfile: ctx.profile !== null,
    role: ctx.user?.role ?? null,
    spreadsheetReady: ctx.panel?.kind === "ready",
    onboardingDone: ctx.profile?.onboardingDone ?? false,
    justConnected,
  });
}
