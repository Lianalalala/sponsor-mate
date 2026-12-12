"use client";

import { useState } from "react";
import { copyVendorLetter, hasUnfilledLetterSignature, type CopyPart, type VendorLetter } from "../../../lib/drafts/vendor-letter-copy";

const field = "mt-2 block w-full rounded-lg border border-[#DDB9C0] bg-white px-3 py-3 text-sm text-[#5B3D46]";
const button = "min-h-11 rounded-lg border border-[#DDB9C0] bg-white px-4 py-2 text-sm font-medium text-[#804553] disabled:cursor-not-allowed disabled:opacity-50";
const labels: Record<CopyPart, string> = { recipient: "收件人", subject: "主旨", body: "正文", all: "全部內容" };

export default function LetterEditor({ letter }: { letter: VendorLetter }) {
  const [subject, setSubject] = useState(letter.draft.subject);
  const [body, setBody] = useState(letter.draft.body);
  const [recipientConfirmed, setRecipientConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [copying, setCopying] = useState(false);
  const signaturePending = hasUnfilledLetterSignature(body);
  async function copy(part: CopyPart) {
    setCopying(true); setMessage("");
    const result = await copyVendorLetter(letter, { subject, body, recipientConfirmed }, part, async text => {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
    });
    setMessage(result.status === "copied" ? `已複製${labels[part]}。尚未寄送或保存。`
      : result.status === "blocked" && result.reason === "signature_placeholder" ? "請先將正文的公版提示替換為社團名稱、寄件人姓名與聯絡方式，再複製正文或全部內容。"
      : result.status === "blocked" ? "請先核對有效收件人，並確認要複製的主旨與正文不為空；主旨不可換行。"
      : "無法使用剪貼簿，內容尚未複製。請選取上方文字，使用鍵盤或手機的複製功能；系統沒有寄送或保存。");
    setCopying(false);
  }
  return <section aria-labelledby="letter-editor-heading" className="mt-6 space-y-5 rounded-xl border border-[#DDB9C0] bg-white p-4 sm:p-6">
    <h2 id="letter-editor-heading" className="text-xl font-semibold">編輯招商信</h2>
    <p className="text-sm leading-6 text-[#85515E]">這是確定性公版，未經審核。請補上社團與寄件人資訊，逐一核對活動內容；本頁不載入或附加任何附件。</p>
    <label className="block text-sm font-medium">收件人候選（來自廠商 Email 欄）
      <input className={field} readOnly value={letter.recipientCandidate ?? ""} placeholder="沒有完整格式有效的 Email，請洽公關長核對資料" autoComplete="off" />
    </label>
    {letter.recipientCandidate ? <label className="flex min-h-11 items-start gap-3 text-sm leading-6">
      <input type="checkbox" checked={recipientConfirmed} onChange={event => { setRecipientConfirmed(event.target.checked); setMessage(""); }} className="mt-1 h-5 w-5 shrink-0" />
      我已人工核對此 Email 是目前正確且允許聯絡的對象。格式檢查不代表信箱存在或窗口已驗證。
    </label> : <p role="status" className="text-sm leading-6 text-[#85515E]">收件人待確認：不會從電話、LINE、混合文字或無效 Email 推測地址。仍可編輯及複製主旨／正文。</p>}
    <label className="block text-sm font-medium">主旨
      <input className={field} value={subject} onChange={event => { setSubject(event.target.value); setMessage(""); }} autoComplete="off" />
    </label>
    <label className="block text-sm font-medium">正文
      <textarea className={`${field} min-h-80 leading-7`} rows={16} value={body} onChange={event => { setBody(event.target.value); setMessage(""); }} autoComplete="off" aria-describedby={signaturePending ? "signature-hint" : undefined} />
    </label>
    {signaturePending && <p id="signature-hint" role="status" className="text-sm leading-6 text-[#85515E]">正文仍保留公版提示。請先補上社團名稱、寄件人姓名與聯絡方式，才能複製正文或全部內容。</p>}
    <div className="flex flex-wrap gap-3" aria-label="手動複製信件內容">
      {(["recipient", "subject", "body", "all"] as const).map(part => <button key={part} type="button" className={button}
        disabled={copying || ((part === "recipient" || part === "all") && (!recipientConfirmed || !letter.recipientCandidate)) ||
          ((part === "subject" || part === "all") && !subject.trim()) || ((part === "body" || part === "all") && (!body.trim() || signaturePending))}
        onClick={() => void copy(part)}>複製{labels[part]}</button>)}
    </div>
    <p role="status" aria-live="polite" className="min-h-6 text-sm leading-6 text-[#85515E]">{message}</p>
    <p className="text-sm leading-6 text-[#85515E]">複製只是將文字放入剪貼簿。Gmail 寄送與寄送後的社團資料庫補登，需由授權人員自行完成。</p>
  </section>;
}
