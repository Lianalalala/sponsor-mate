// 公關長 onboarding 的步驟順序（12/11 Liana 定）：
// 登入 → 個人資料 → 連接社團帳號 → 確認社團資料 → 建立社團資料庫（S03）→ 匯入舊資料（可跳過）→ 邀請組員（可跳過）→ dashboard
// 組員：登入 → 個人資料 → 我的工作。組員由公關長邀請，不能自己連接社團（D-020）。
//
// 這裡只決定「下一步去哪」，不做權限檢查；每一頁和每個 API 在伺服器端都會再檢查一次。
// 純函式，不連資料庫，方便測試。

import type { MemberRole } from "../members.ts";

export type OnboardingStep =
  | "welcome"
  | "profile"
  | "club"
  | "confirm"
  | "database"
  | "import"
  | "invite";

export const STEP_PATH: Record<OnboardingStep, string> = {
  welcome: "/onboarding",
  profile: "/onboarding/profile",
  club: "/onboarding/club",
  confirm: "/onboarding/club/confirm",
  database: "/onboarding/database",
  import: "/onboarding/import",
  invite: "/onboarding/invite",
};

/** 公關長走完的步驟數，用在進度條（welcome 不算） */
export const LEAD_STEPS: OnboardingStep[] = ["profile", "club", "confirm", "database", "import", "invite"];

export function stepNumber(step: OnboardingStep): number {
  return LEAD_STEPS.indexOf(step) + 1;
}

export interface OnboardingState {
  signedIn: boolean;
  hasProfile: boolean;
  role: MemberRole | null;
  /** 社團資料庫試算表已經建好並綁定 */
  spreadsheetReady: boolean;
  /** 公關長按過最後一步的「完成」或「稍後再邀請」 */
  onboardingDone: boolean;
  /** 剛從 Google 授權回來（首頁網址帶 connect=ok） */
  justConnected: boolean;
}

/** 回傳要去的網址：還在 onboarding 就回傳某一步，走完了回傳 /dashboard（M8：組員也用首頁 Agent） */
export function nextPath(state: OnboardingState): string {
  if (!state.signedIn) return STEP_PATH.welcome;
  if (!state.hasProfile) return STEP_PATH.profile;
  if (state.role === null) return STEP_PATH.club;
  if (state.role === "member") return "/dashboard";
  if (state.justConnected) return STEP_PATH.confirm;
  if (!state.spreadsheetReady) return STEP_PATH.database;
  if (!state.onboardingDone) return STEP_PATH.import;
  return "/dashboard";
}
