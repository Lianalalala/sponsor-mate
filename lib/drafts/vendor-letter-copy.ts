// 瀏覽器純函式；只接觸已授權畫面資料及明確注入的剪貼簿操作，不載入 DAL／OAuth。
import { cleanEmail } from "../washing/email.ts";
import type { VendorLetter } from "./vendor-letter.ts";
export type { VendorLetter } from "./vendor-letter.ts";

/** 只接受整個 Email 欄位，不從混合文字、主要聯絡資訊或多個地址猜收件人。 */
export function recipientCandidate(raw: string): string | null {
  const value = raw.trim();
  const checked = cleanEmail(value);
  if (checked.check !== "valid" || checked.value !== value.toLowerCase() || /[\s\p{Cc}]/u.test(value)) return null;
  const [local, domain] = value.split("@");
  if (!local || !domain || value.length > 254 || local.length > 64 ||
    local.startsWith(".") || local.endsWith(".") || local.includes("..") ||
    domain.split(".").some(label => label.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label))) return null;
  return value;
}
export interface LetterEdits { readonly subject: string; readonly body: string; readonly recipientConfirmed: boolean }
export type CopyPart = "recipient" | "subject" | "body" | "all";
export type CopyResult = { status: "copied" | "unavailable" } | { status: "blocked"; reason?: "signature_placeholder" };

/** 只辨識本公版的明確提示，不推測署名是否真實、完整或已經核准。 */
export function hasUnfilledLetterSignature(body: string): boolean {
  return body.normalize("NFKC").replace(/\s/gu, "").includes("[請補上社團名稱、寄件人姓名與聯絡方式]");
}

/** 只複製當下編輯文字，不改變核准、寄送或保存狀態。 */
export async function copyVendorLetter(letter: VendorLetter, edits: LetterEdits, part: CopyPart,
  writeText: (text: string) => Promise<void>): Promise<CopyResult> {
  if ((part === "recipient" || part === "all") &&
    (!edits.recipientConfirmed || !letter.recipientCandidate || !recipientCandidate(letter.recipientCandidate))) return { status: "blocked" };
  if ((part === "subject" || part === "all") && (!edits.subject.trim() || /[\r\n\u0085\u2028\u2029]/u.test(edits.subject))) return { status: "blocked" };
  if ((part === "body" || part === "all") && !edits.body.trim()) return { status: "blocked" };
  if ((part === "body" || part === "all") && hasUnfilledLetterSignature(edits.body)) {
    return { status: "blocked", reason: "signature_placeholder" };
  }
  const text = part === "recipient" ? letter.recipientCandidate! : part === "subject" ? edits.subject : part === "body" ? edits.body
    : `收件人：${letter.recipientCandidate}\n主旨：${edits.subject}\n\n${edits.body}`;
  try { await writeText(text); return { status: "copied" }; }
  catch { return { status: "unavailable" }; }
}
