"use client";

import { useState } from "react";

// 寄送結果不明的確認卡（D-033）。
// 系統寄信時沒收到 Gmail 的回應，不知道有沒有寄出。由人到 Gmail 搜尋後手動確認：
// - 確認已寄出：這封算 1 封今日額度
// - 確認沒寄出：釋放額度，之後可以重寄（不會自動重寄，避免廠商收到兩封）
// 這張卡片只負責畫面，按鈕只呼叫 onConfirm，不呼叫 Gmail 或 Neon。

/** open：還沒確認；sent：確認已寄出；not_sent：確認沒寄出 */
export type UnknownSendStatus = "open" | "sent" | "not_sent";

export interface UnknownSendCardProps {
  to: string;
  subject: string;
  /** 例如「今天 09:40」 */
  sentLabel: string;
  sender: string;
  /** 貼到 Gmail 搜尋的字串，例如 rfc822msgid:xxx */
  searchQuery: string;
  status: UnknownSendStatus;
  onConfirm: (result: "sent" | "not_sent") => void;
  demo?: boolean;
}

export default function UnknownSendCard({ to, subject, sentLabel, sender, searchQuery, status, onConfirm, demo = false }: UnknownSendCardProps) {
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const [confirmingNotSent, setConfirmingNotSent] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(searchQuery);
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[#F2C9BC] bg-[#FFFBF9] p-4">
      <dl className="grid grid-cols-[56px_minmax(0,1fr)] gap-y-1.5 text-[13px]">
        <dt className="text-ink-muted">收件人</dt>
        <dd className="break-words">{to}</dd>
        <dt className="text-ink-muted">主旨</dt>
        <dd className="break-words">{subject}</dd>
        <dt className="text-ink-muted">送出</dt>
        <dd>{sentLabel}・{sender}</dd>
      </dl>

      <div className="border-t border-[#F2DDD5] pt-2.5 text-[13px]">
        <p className="mb-1.5 text-ink-muted">Gmail 搜尋字串</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2.5 py-2 text-xs break-all">{searchQuery}</code>
          <button
            type="button"
            onClick={copy}
            className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium hover:border-rose-strong"
          >
            {copied === "ok" ? "已複製" : "複製"}
          </button>
        </div>
        {copied === "failed" && <p className="mt-1 text-xs text-[#B4361F]">沒辦法自動複製，請手動選取上面的字串。</p>}
        <p className="mt-1.5 text-xs text-ink-muted">確認前這封先占 1 封今日額度。系統不會自動重寄。</p>
      </div>

      {status === "sent" && (
        <p role="status" className="rounded-lg bg-[#E7F5EC] px-3 py-2 text-[13px] text-[#1E6B3A]">
          已確認寄出，這封算 1 封今日額度{demo && "（示意：沒有存檔）"}
        </p>
      )}
      {status === "not_sent" && (
        <p role="status" className="rounded-lg bg-rose-soft px-3 py-2 text-[13px] text-rose-strong">
          已確認沒寄出，額度已釋放，之後可以重寄{demo && "（示意：沒有存檔，也沒有重寄）"}
        </p>
      )}

      {status === "open" && confirmingNotSent && (
        <div className="flex flex-col gap-2 rounded-lg border border-[#E3B341] bg-[#FFF8E6] p-3 text-[13px]">
          <p>確定在 Gmail 搜尋不到這封嗎？如果其實有寄出，重寄會讓廠商收到兩封。</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { setConfirmingNotSent(false); onConfirm("not_sent"); }}
              className="min-h-10 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover"
            >
              確定沒寄出
            </button>
            <button
              type="button"
              onClick={() => setConfirmingNotSent(false)}
              className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {status === "open" && !confirmingNotSent && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onConfirm("sent")}
            className="min-h-10 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover"
          >
            確認已寄出
          </button>
          <button
            type="button"
            onClick={() => setConfirmingNotSent(true)}
            className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium hover:border-rose-strong"
          >
            確認沒寄出（可重寄）
          </button>
        </div>
      )}
    </div>
  );
}
