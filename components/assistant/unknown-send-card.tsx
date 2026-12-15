"use client";

import { useState } from "react";

import { Button, Callout, Card, StatusChip } from "@/components/ui";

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
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-table">
        <span className="font-medium text-text">寄送結果確認</span>
        <StatusChip
          status={status === "sent" ? "sent" : status === "not_sent" ? "failed" : "unknown"}
          label={status === "not_sent" ? "確認沒寄出" : undefined}
          className="ml-auto"
        />
      </div>
      <div className="flex flex-col gap-3 px-4 py-3">
        <dl className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-table">
          <dt className="text-text-muted">收件人</dt>
          <dd className="break-words text-text">{to}</dd>
          <dt className="text-text-muted">主旨</dt>
          <dd className="break-words text-text">{subject}</dd>
          <dt className="text-text-muted">送出</dt>
          <dd className="text-text">{sentLabel}・{sender}</dd>
        </dl>

        <div className="border-t border-border pt-3 text-table">
          <p className="mb-1.5 text-text-muted">Gmail 搜尋字串</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 rounded-control border border-border bg-surface px-2.5 py-1.5 text-caption break-all text-text">{searchQuery}</code>
            <Button variant="secondary" size="sm" onClick={copy}>
              {copied === "ok" ? "已複製" : "複製"}
            </Button>
          </div>
          {copied === "failed" && <p className="mt-1 text-caption text-red-fg">沒辦法自動複製，請手動選取上面的字串。</p>}
          <p className="mt-1.5 text-caption text-text-muted">確認前這封先占 1 封今日額度。系統不會自動重寄。</p>
        </div>

        {status === "sent" && (
          <Callout tone="success">已確認寄出，這封算 1 封今日額度{demo && "（沒有存檔）"}</Callout>
        )}
        {status === "not_sent" && (
          <Callout tone="info">已確認沒寄出，額度已釋放，之後可以重寄{demo && "（沒有存檔，也沒有重寄）"}</Callout>
        )}

        {status === "open" && confirmingNotSent && (
          <Callout tone="warning" title="確定在 Gmail 搜尋不到這封嗎？如果其實有寄出，重寄會讓廠商收到兩封。">
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="primary" size="sm" onClick={() => { setConfirmingNotSent(false); onConfirm("not_sent"); }}>
                確定沒寄出
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmingNotSent(false)}>
                取消
              </Button>
            </div>
          </Callout>
        )}
      </div>

      {status === "open" && !confirmingNotSent && (
        <div className="flex flex-wrap gap-2 border-t border-border bg-surface px-4 py-2.5">
          <Button variant="primary" size="sm" onClick={() => onConfirm("sent")}>
            確認已寄出
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setConfirmingNotSent(true)}>
            確認沒寄出（可重寄）
          </Button>
        </div>
      )}
    </Card>
  );
}
