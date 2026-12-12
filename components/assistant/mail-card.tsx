"use client";

import { useId, useState } from "react";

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
    <div className="flex flex-col gap-2.5 rounded-xl border border-line-strong bg-field p-4">
      {review && (
        <div className="flex flex-col gap-1 border-b border-line pb-2.5 text-[13px]">
          <p>
            <span className="font-semibold">{review.submittedBy}</span>
            <span className="text-ink-muted"> 送審・{review.submittedLabel}</span>
            {review.revision > 1 && (
              <span className="ml-1.5 rounded-full bg-[#FFF3D6] px-2 py-0.5 text-xs text-[#8A5A00]">第 {review.revision} 版・退回後重送</span>
            )}
          </p>
          {review.note && <p className="text-ink">組員說明：{review.note}</p>}
        </div>
      )}
      <dl className="grid grid-cols-[56px_minmax(0,1fr)] gap-y-1.5 text-[13px]">
        <dt className="text-ink-muted">收件人</dt>
        <dd className="break-words">{to}</dd>
        <dt className="text-ink-muted">主旨</dt>
        <dd className="break-words">{subject}</dd>
        <dt className="text-ink-muted">附件</dt>
        <dd className="break-words">{attachments.length ? attachments.join("、") : "（沒有附件）"}</dd>
      </dl>

      <div className="border-t border-line pt-2.5">
        {editing ? (
          <>
            <label htmlFor={bodyId} className="sr-only">信件內文</label>
            <textarea
              id={bodyId}
              value={currentBody}
              onChange={(e) => setCurrentBody(e.target.value)}
              rows={9}
              className="w-full resize-y rounded-lg border border-line-strong p-2.5 text-[13px] leading-relaxed"
            />
          </>
        ) : (
          <p className="text-[13px] leading-relaxed whitespace-pre-line text-ink">{currentBody}</p>
        )}
      </div>

      <div className={`text-xs ${allPassed ? "text-[#1E6B3A]" : "text-[#B4361F]"}`}>
        <p className="flex items-center gap-1.5 font-medium">
          {allPassed ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
          寄前檢核 {passedCount}/{checks.length} 通過（{checks.map((c) => c.label).join("、")}）
        </p>
        {checks.filter((c) => !c.passed).map((c) => (
          <p key={c.label} className="mt-1 pl-5">{c.label}：{c.note ?? "沒有通過"}</p>
        ))}
        {edited && !locked && (
          <p className="mt-1 pl-5 text-[#8A5A00]">內文改過了；接上真的功能後，送出前會重新檢核。</p>
        )}
      </div>

      {status === "submitted" && (
        <p role="status" className="rounded-lg bg-rose-soft px-3 py-2 text-[13px] text-rose-strong">
          已送公關長審核{demo && "（示意：只改了畫面，沒有真的送出）"}
        </p>
      )}
      {status === "returned" && (
        <p role="status" className="rounded-lg bg-[#FFF3D6] px-3 py-2 text-[13px] text-[#8A5A00]">
          已退回{review ? `給${review.submittedBy}` : ""}：{returnedComment}{demo && "（示意：只改了畫面）"}
        </p>
      )}
      {status === "sent" && (
        <p role="status" className="rounded-lg bg-[#E7F5EC] px-3 py-2 text-[13px] text-[#1E6B3A]">
          已寄出{demo && "（示意：沒有呼叫 Gmail，沒有真的寄出）"}
        </p>
      )}

      {!locked && confirming && (
        <div className="flex flex-col gap-2 rounded-lg border border-[#E3B341] bg-[#FFF8E6] p-3 text-[13px]">
          <p>確定要寄給 {to} 嗎？寄出後無法收回。</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { setConfirming(false); onSubmit(currentBody); }}
              className="min-h-10 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover"
            >
              確定寄出
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {!locked && returning && (
        <div className="flex flex-col gap-2 rounded-lg border border-line-strong bg-white p-3 text-[13px]">
          <label htmlFor={commentId} className="font-medium">留言給{review?.submittedBy ?? "組員"}（要改哪裡）</label>
          <textarea
            id={commentId}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            placeholder="例如：附件請換成 v3，第二段的人數改成 450"
            className="w-full resize-y rounded-lg border border-line-strong p-2.5"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!comment.trim()}
              onClick={() => { setReturning(false); setReturnedComment(comment.trim()); onReturn?.(comment.trim()); }}
              className="min-h-10 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover disabled:cursor-not-allowed disabled:bg-[#D9AEB3]"
            >
              送出退回
            </button>
            <button
              type="button"
              onClick={() => setReturning(false)}
              className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {!locked && !confirming && !returning && sendBlockedReason && (
        <p className="text-xs text-[#B4361F]">{sendBlockedReason}</p>
      )}

      {!locked && !confirming && !returning && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium hover:border-rose-strong"
          >
            {editing ? "完成修改" : "修改"}
          </button>
          {onReturn && (
            <button
              type="button"
              disabled={editing}
              onClick={() => setReturning(true)}
              className="min-h-10 rounded-lg border border-line-strong bg-white px-3.5 font-medium hover:border-rose-strong disabled:cursor-not-allowed disabled:text-ink-faint"
            >
              退回（附留言）
            </button>
          )}
          <button
            type="button"
            disabled={editing || !allPassed || (canSend && Boolean(sendBlockedReason))}
            onClick={() => (canSend ? setConfirming(true) : onSubmit(currentBody))}
            className="min-h-10 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover disabled:cursor-not-allowed disabled:bg-[#D9AEB3]"
          >
            {canSend ? "核准並寄出" : "送公關長審核"}
          </button>
        </div>
      )}
    </div>
  );
}
