// 個人資料（12/11 Liana 定）：名字必填，職稱、屆數選填。Email 來自 Google 登入，不能改。
// 存在 Neon 的 user_profile 表（一人一列，key 是 Better Auth 的 user id）。

export const PROFILE_TEXT_MAX = 30;

export interface ProfileInput {
  displayName: string;
  title: string | null;
  cohort: string | null;
}

export type ProfileResult = { ok: true; profile: ProfileInput } | { ok: false; field: keyof ProfileInput; message: string };

function clean(input: unknown): string {
  if (typeof input !== "string") return "";
  return input.normalize("NFC").replace(/\s+/gu, " ").trim();
}

function checkText(value: string, label: string): string | null {
  // 看不見的控制字元不允許，避免看起來一樣其實不同
  if (/[\p{Cc}\p{Cf}]/u.test(value)) return `${label}有無法顯示的字元，請重新輸入`;
  if ([...value].length > PROFILE_TEXT_MAX) return `${label}最多 ${PROFILE_TEXT_MAX} 個字`;
  return null;
}

export function validateProfile(raw: { displayName?: unknown; title?: unknown; cohort?: unknown }): ProfileResult {
  const displayName = clean(raw.displayName);
  const title = clean(raw.title);
  const cohort = clean(raw.cohort);
  if (displayName === "") return { ok: false, field: "displayName", message: "請填名字" };
  for (const [field, value, label] of [
    ["displayName", displayName, "名字"],
    ["title", title, "職稱"],
    ["cohort", cohort, "屆數"],
  ] as const) {
    const message = checkText(value, label);
    if (message) return { ok: false, field, message };
  }
  return { ok: true, profile: { displayName, title: title || null, cohort: cohort || null } };
}
