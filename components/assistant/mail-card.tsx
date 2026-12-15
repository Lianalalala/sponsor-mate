"use client";

import { useId, useState } from "react";

import { Badge, Button, Callout, Card, cn, IconCheck, IconClose, IconEdit, IconSend, StatusChip, Textarea, type StatusKey } from "@/components/ui";

// 共用的信件卡片：組員送審、公關長核准都用這個。
//
// 重要：這張卡片只負責「畫面」。按下送審／寄出只會呼叫 onSubmit，
// 卡片本身不呼叫 Gmail、Neon 或 AI。寄出一律要人按這顆按鈕（AGENTS.md 核心原則），
// 小幫手不能自己寄。

export interface MailCardCheck {
  label: string;
  passed: boolean;
  note?: string;
}

/** draft：還沒送出；submitted：已送公關長審核；sent：已寄出；returned：公關長退回 */
export type MailCardStatus = "draft" | "submitted" | "sent" | "returned";

/** 公關長審核時多顯示的送審資訊 */
export interface MailCardReview {
  submittedBy: string;
  /** 例如「今天 10:12」 */
  submittedLabel: string;
  /** 第幾版；大於 1 代表退回後重送 */
  revision: number;
  /** 組員送審時的說明 */
  note?: string;
}

export interface MailCardProps {
  to: string;
  subject: string;
  attachments: string[];
  body: string;
  checks: MailCardCheck[];
  /** true：顯示「核准並寄出」；false：顯示「送公關長審核」 */
  canSend: boolean;
  status: MailCardStatus;
  /** 送審或寄出；body 是修改後的內文 */
  onSubmit: (body: string) => void;
  /** 目前是示意版（沒有真的寄出），在完成訊息上註明 */
  demo?: boolean;
  /** 有傳就是公關長審核模式：顯示送審資訊和「退回（附留言）」 */
  review?: MailCardReview;
  /** 退回並留言給組員（審核模式才有） */
  onReturn?: (comment: string) => void;
  /** 有值時鎖住寄出鈕並顯示原因，例如今日額度已滿 */
  sendBlockedReason?: string;
}

const STATUS_KEY: Record<MailCardStatus, StatusKey> = { draft: "draft", submitted: "in_review", sent: "sent", returned: "rejected" };

export default function MailCard({
  to, subject, attachments, body, checks, canSend, status, onSubmit, demo = false,
  review, onReturn, sendBlockedReason,
}: MailCardProps) {
  const [currentBody, setCurrentBody] = useState(body);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [returning, setReturning] = useState(false);
  const [comment, setComment] = useState("");
  const [returnedComment, setReturnedComment] = useState("");
  const bodyId = useId();
  const commentId = useId();

  const passedCount = checks.filter((c) => c.passed).length;
  const allPassed = passedCount === checks.length;
  const edited = currentBody !== body;
  const locked = status !== "draft";

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-table">
        {review ? (
          <p className="min-w-0">
            <span className="font-medium text-text">{review.submittedBy}</span>
            <span className="text-text-muted"> 送審・{review.submittedLabel}</span>
          </p>
        ) : (
          <span className="font-medium text-text">{canSend ? "邀約信" : "邀約信草稿"}</span>
        )}
        {review && review.revision > 1 && <Badge tone="orange">第 {review.revision} 版・退回後重送</Badge>}
        <StatusChip status={STATUS_KEY[status]} className="ml-auto" />
      </div>

      <div className="flex flex-col gap-3 px-4 py-3">
        {review?.note && <p className="text-table text-text">組員說明：{review.note}</p>}
        <dl className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-table">
          <dt className="text-text-muted">收件人</dt>
          <dd className="break-words text-text">{to}</dd>
          <dt className="text-text-muted">主旨</dt>
          <dd className="break-words font-medium text-text">{subject}</dd>
          <dt className="text-text-muted">附件</dt>
          <dd className="break-words text-text">{attachments.length ? attachments.join("、") : "（沒有附件）"}</dd>
        </dl>

        <div className="border-t border-border pt-3">
          {editing ? (
            <>
              <label htmlFor={bodyId} className="sr-only">信件內文</label>
              <Textarea
                id={bodyId}
                value={currentBody}
                onChange={(e) => setCurrentBody(e.target.value)}
                rows={9}
                className="resize-y text-table"
              />
            </>
          ) : (
            <p className="text-table leading-relaxed whitespace-pre-line text-text">{currentBody}</p>
          )}
        </div>

        <div className={cn("text-caption", allPassed ? "text-green-fg" : "text-red-fg")}>
          <p className="flex items-center gap-1.5 font-medium">
            {allPassed ? <IconCheck size={14} /> : <IconClose size={14} />}
            寄前檢核 {passedCount}/{checks.length} 通過（{checks.map((c) => c.label).join("、")}）
          </p>
          {checks.filter((c) => !c.passed).map((c) => (
            <p key={c.label} className="mt-1 pl-5">{c.label}：{c.note ?? "沒有通過"}</p>
          ))}
          {edited && !locked && (
            <p className="mt-1 pl-5 text-orange-fg">內文改過了；送出前會重新檢核。</p>
          )}
        </div>

        {status === "submitted" && (
          <Callout tone="info">已送公關長審核{demo && "（只改了畫面，沒有真的送出）"}</Callout>
        )}
        {status === "returned" && (
          <Callout tone="warning">已退回{review ? `給${review.submittedBy}` : ""}：{returnedComment}{demo && "（只改了畫面）"}</Callout>
        )}
        {status === "sent" && (
          <Callout tone="success">已寄出{demo && "（沒有呼叫 Gmail，沒有真的寄出）"}</Callout>
        )}

        {!locked && confirming && (
          <Callout
            tone="warning"
            title={`確定要寄給 ${to} 嗎？寄出後無法收回。`}
          >
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="primary" size="sm" icon={<IconSend size={12} />} onClick={() => { setConfirming(false); onSubmit(currentBody); }}>
                確定寄出
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>
                取消
              </Button>
            </div>
          </Callout>
        )}

        {!locked && returning && (
          <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-3 text-table">
            <label htmlFor={commentId} className="font-medium text-text">留言給{review?.submittedBy ?? "組員"}（要改哪裡）</label>
            <Textarea
              id={commentId}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              placeholder="例如：附件請換成 v3，第二段的人數改成 450"
              className="resize-y"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={!comment.trim()}
                onClick={() => { setReturning(false); setReturnedComment(comment.trim()); onReturn?.(comment.trim()); }}
              >
                送出退回
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setReturning(false)}>
                取消
              </Button>
            </div>
          </div>
        )}

        {!locked && !confirming && !returning && sendBlockedReason && (
          <p className="text-caption text-red-fg">{sendBlockedReason}</p>
        )}
      </div>

      {!locked && !confirming && !returning && (
        <div className="flex flex-wrap gap-2 border-t border-border bg-surface px-4 py-2.5">
          <Button
            variant="primary"
            size="sm"
            icon={canSend ? <IconSend size={12} /> : undefined}
            disabled={editing || !allPassed || (canSend && Boolean(sendBlockedReason))}
            onClick={() => (canSend ? setConfirming(true) : onSubmit(currentBody))}
          >
            {canSend ? "核准並寄出" : "送公關長審核"}
          </Button>
          <Button variant="secondary" size="sm" icon={<IconEdit size={12} />} onClick={() => setEditing((v) => !v)}>
            {editing ? "完成修改" : "修改"}
          </Button>
          {onReturn && (
            <Button variant="secondary" size="sm" disabled={editing} onClick={() => setReturning(true)}>
              退回（附留言）
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
