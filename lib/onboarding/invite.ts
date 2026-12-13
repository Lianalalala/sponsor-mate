// onboarding 最後一步：公關長邀請組員（D-020：組員只能由公關長邀請）。
// 邀請＝把 email 加進 club_member、角色是組員；組員之後用自己的個人 Google 帳號登入就有權限。
// 角色先只給組員：一個社團能不能有多位公關長還在待定事項。

import { normalizeEmail } from "../members.ts";

export const INVITE_MAX = 20;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export type InviteParse =
  | { ok: true; emails: string[] }
  | { ok: false; message: string };

/** 整理表單送來的 email：去空白、轉小寫、去重複；空的欄位略過 */
export function parseInviteEmails(raw: unknown[], selfEmail: string): InviteParse {
  const self = normalizeEmail(selfEmail);
  const emails: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const email = normalizeEmail(value);
    if (email === "") continue;
    if (!EMAIL.test(email)) return { ok: false, message: `「${email}」不是有效的 Email` };
    if (email === self) return { ok: false, message: "不用邀請自己" };
    if (!emails.includes(email)) emails.push(email);
  }
  if (emails.length === 0) return { ok: false, message: "請至少填一個組員的 Email，或按「稍後再邀請」" };
  if (emails.length > INVITE_MAX) return { ok: false, message: `一次最多邀請 ${INVITE_MAX} 位` };
  return { ok: true, emails };
}
