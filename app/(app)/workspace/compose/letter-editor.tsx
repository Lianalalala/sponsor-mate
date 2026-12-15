"use client";

import { useState } from "react";
import { copyVendorLetter, type CopyPart, type VendorLetter } from "../../../../lib/drafts/vendor-letter-copy";

// 註：這個檔案會被 lib/drafts/__tests__ 直接轉譯測試，測試只允許 react 與 vendor-letter-copy，
// 所以不從 @/components/ui 匯入；class 與 <Input>／<Textarea>／<Button variant="secondary"> 相同。

const control =
  "mt-1 block w-full rounded-control border border-border-strong bg-canvas text-body font-normal text-text placeholder:text-text-faint " +
  "focus:border-rose focus:outline-none focus:ring-2 focus:ring-rose-soft read-only:bg-surface";
const button =
  "inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-control border border-border-strong bg-canvas px-3 text-body font-medium text-text hover:bg-subtle " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose disabled:cursor-not-allowed disabled:opacity-50";
const labels: Record<CopyPart, string> = { recipient: "收件人", subject: "主旨", body: "正文", all: "全部內容" };

export default function LetterEditor({ letter }: { letter: VendorLetter }) {
  const [subject, setSubject] = useState(letter.draft.subject);
  const [body, setBody] = useState(letter.draft.body);
  const [recipientConfirmed, setRecipientConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [copying, setCopying] = useState(false);
  async function copy(part: CopyPart) {
    setCopying(true); setMessage("");
    const result = await copyVendorLetter(letter, { subject, body, recipientConfirmed }, part, async text => {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
    });
    setMessage(result.status === "copied" ? `已複製${labels[part]}。尚未寄送或保存。`
      : result.status === "blocked" ? "請先核對有效收件人，並確認要複製的主旨與正文不為空；主旨不可換行。"
      : "無法使用剪貼簿，內容尚未複製。請選取上方文字，使用鍵盤或手機的複製功能；系統沒有寄送或保存。");
    setCopying(false);
  }
  return <section aria-labelledby="letter-editor-heading" className="mt-4 rounded-card border border-border bg-canvas">
    <div className="border-b border-border px-4 py-3">
      <h2 id="letter-editor-heading" className="text-body font-semibold text-text">編輯招商信</h2>
      <p className="mt-0.5 text-table text-text-muted">這是確定性公版，未經審核。請補上社團與寄件人資訊，逐一核對活動內容；本頁不載入或附加任何附件。</p>
    </div>
    <div className="space-y-4 px-4 py-4">
      <label className="block text-table font-medium text-text">收件人候選（來自廠商 Email 欄）
        <input className={`${control} h-8 px-2.5`} readOnly value={letter.recipientCandidate ?? ""} placeholder="沒有完整格式有效的 Email，請洽公關長核對資料" autoComplete="off" />
      </label>
      {letter.recipientCandidate ? <label className="flex items-start gap-2 text-table text-text">
        <input type="checkbox" checked={recipientConfirmed} onChange={event => { setRecipientConfirmed(event.target.checked); setMessage(""); }} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-rose-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose" />
        我已人工核對此 Email 是目前正確且允許聯絡的對象。格式檢查不代表信箱存在或窗口已驗證。
      </label> : <p role="status" className="text-table text-text-muted">收件人待確認：不會從電話、LINE、混合文字或無效 Email 推測地址。仍可編輯及複製主旨／正文。</p>}
      <label className="block text-table font-medium text-text">主旨
        <input className={`${control} h-8 px-2.5`} value={subject} onChange={event => { setSubject(event.target.value); setMessage(""); }} autoComplete="off" />
      </label>
      <label className="block text-table font-medium text-text">正文
        <textarea className={`${control} min-h-80 px-2.5 py-1.5 leading-relaxed`} rows={16} value={body} onChange={event => { setBody(event.target.value); setMessage(""); }} autoComplete="off" />
      </label>
      <div className="flex flex-wrap gap-2" aria-label="手動複製信件內容">
        {(["recipient", "subject", "body", "all"] as const).map(part => <button key={part} type="button" className={button}
          disabled={copying || ((part === "recipient" || part === "all") && (!recipientConfirmed || !letter.recipientCandidate)) ||
            ((part === "subject" || part === "all") && !subject.trim()) || ((part === "body" || part === "all") && !body.trim())}
          onClick={() => void copy(part)}>複製{labels[part]}</button>)}
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-table text-text-muted">{message}</p>
      <p className="text-caption text-text-muted">複製只是將文字放入剪貼簿。Gmail 寄送與寄送後的社團資料庫補登，需由授權人員自行完成。</p>
    </div>
  </section>;
}
