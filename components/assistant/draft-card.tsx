"use client";

import { useState } from "react";

import {
  Button, Callout, Card, cn, Field, IconCheck, IconClock, IconEdit, IconFile, IconRefresh, IconSend, Input, StatusChip, Textarea,
} from "@/components/ui";
import { ConfirmDialog, Dialog, useToast } from "@/components/ui/client";
import type { DraftCardData } from "@/lib/agent/cards";
import type { DraftStatus } from "@/lib/tasks/status";

// 信件卡片（M9，參考 Attio 的 email composer）：收件者、主旨、內文、附件一目了然；首頁對話與待辦共用同一張。
// 三個主要動作：
//   編輯           在卡片裡改主旨、內文（存成新版本，跟邀約信頁同一個 API；改過要重新核准）
//   稍後再確認      卡片收起；這封草稿會留在待辦「草稿待確認」
//   核准並寄出／送公關長審核／（公關長看送審的信）核准並寄出、退回
// 寄出走現有的核准＋寄信 API（寄前檢核與每日上限照跑）；送審、退回寫 mail_review_event。
// 按鈕只決定畫面，API 會再檢查角色與分配（lib/mail-drafts/access.ts）。Agent 沒有這些動作的工具（D-038）。

async function post(url: string, body: object) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

const FINAL: DraftStatus[] = ["sent", "sending", "unknown"];

export default function DraftCard({ draft: initial, onChanged, defaultCollapsed = false }: {
  draft: DraftCardData;
  /** 狀態改變後（寄出、送審、退回）通知外層重新讀待辦 */
  onChanged?: (status: DraftStatus) => void;
  defaultCollapsed?: boolean;
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState(initial);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmSend, setConfirmSend] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const canSend = draft.to.length > 0;
  const open = (!FINAL.includes(draft.status) && draft.status !== "in_review") || (draft.mode === "review" && draft.status === "in_review");

  const update = (patch: Partial<DraftCardData>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (patch.status && patch.status !== draft.status) onChanged?.(patch.status);
  };

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const saveEdit = () => run(async () => {
    const r = await post("/api/mail-drafts/save", { draftId: draft.id, revision: draft.revision, subject, body });
    const changed = r.revision !== draft.revision;
    // 改過內容：核准失效；送審中的信要重新送審（已退回的維持已退回，直到重新送審）
    update({
      revision: r.revision, subject: subject.trim(), body: body.trim(),
      approved: changed ? false : draft.approved,
      status: changed && (draft.status === "approved" || draft.status === "in_review") ? "draft" : draft.status,
    });
    setEditing(false);
  });

  const regenerate = () => run(async () => {
    const r = await post("/api/mail-drafts/regenerate", { draftId: draft.id, revision: draft.revision });
    update({ revision: r.revision, subject: r.subject, body: r.body, to: r.to, attachments: r.attachments, approved: false, status: draft.status === "rejected" ? "rejected" : "draft" });
    setSubject(r.subject);
    setBody(r.body);
  });

  const approveAndSend = () => run(async () => {
    setConfirmSend(false);
    if (!draft.approved) await post("/api/mail-drafts/approve", { draftId: draft.id, revision: draft.revision });
    update({ approved: true });
    const result = await post("/api/mail-send", { draftId: draft.id, revision: draft.revision, requestId: crypto.randomUUID() });
    const status = result.status === "sent" ? "sent" : "unknown";
    update({ approved: true, status, sendStatus: status });
    toast({ title: status === "sent" ? `已寄出給「${draft.vendorName}」` : "寄送結果待確認", tone: status === "sent" ? "success" : "info" });
  });

  const submit = () => run(async () => {
    await post("/api/mail-drafts/submit", { draftId: draft.id, revision: draft.revision });
    update({ status: "in_review" });
    toast({ title: "已送公關長審核", description: "公關長核准後就會寄出。", tone: "success" });
  });

  const reject = () => run(async () => {
    await post("/api/mail-drafts/reject", { draftId: draft.id, revision: draft.revision, note });
    setRejecting(false);
    update({ status: "rejected", rejectNote: note.trim() });
    toast({ title: "已退回給組員", tone: "info" });
  });

  if (collapsed) {
    return (
      <li>
        <Card className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-table text-text-muted">
          <StatusChip status={draft.status} />
          <span className="min-w-0 flex-1 truncate">「{draft.vendorName}」的信已留在待辦，之後再確認。</span>
          <Button variant="ghost" size="sm" onClick={() => setCollapsed(false)}>打開</Button>
        </Card>
      </li>
    );
  }

  return (
    <li>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <span className="text-body font-medium text-text">{draft.vendorName}</span>
          <span className="text-table text-text-muted">{draft.eventName}</span>
          <StatusChip status={draft.status} className="ml-auto" />
        </div>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-table">
            <dt className="text-text-muted">收件者</dt>
            <dd className="break-words text-text">{canSend ? draft.to.join("、") : <span className="text-orange-fg">沒有 Email，不能用系統寄出</span>}</dd>
            {!editing && (
              <>
                <dt className="text-text-muted">主旨</dt>
                <dd className="break-words font-medium text-text">{draft.subject}</dd>
              </>
            )}
            <dt className="text-text-muted">附件</dt>
            <dd>
              {draft.attachments.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {draft.attachments.map((a) => (
                    <li key={a} className="inline-flex items-center gap-1 rounded-control border border-border bg-surface px-1.5 py-0.5 text-caption text-text">
                      <IconFile size={12} className="text-text-muted" />
                      企劃書 {a}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-text-muted">無</span>
              )}
            </dd>
          </dl>
          {draft.status === "rejected" && draft.rejectNote && <Callout tone="warning" title="公關長退回的原因">{draft.rejectNote}</Callout>}
          {editing ? (
            <div className="space-y-3 border-t border-border pt-3">
              <Field label="主旨">{(p) => <Input {...p} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />}</Field>
              <Field label="內文">{(p) => <Textarea {...p} value={body} onChange={(e) => setBody(e.target.value)} rows={14} />}</Field>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" loading={busy} disabled={!subject.trim() || !body.trim()} onClick={() => void saveEdit()}>
                  {busy ? "儲存中…" : draft.approved ? "儲存（要重新核准）" : "儲存"}
                </Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setEditing(false); setSubject(draft.subject); setBody(draft.body); }}>取消</Button>
              </div>
            </div>
          ) : (
            <div className="border-t border-border pt-3">
              <p className={cn("whitespace-pre-wrap text-body leading-relaxed text-text", !expanded && "line-clamp-6")}>{draft.body}</p>
              <button type="button" onClick={() => setExpanded(!expanded)} className="mt-1 text-caption text-text-muted hover:text-text">{expanded ? "收起" : "看完整內容"}</button>
            </div>
          )}
          {error && <Callout tone="error">{error}</Callout>}
          {draft.status === "unknown" && <Callout tone="warning">已呼叫 Gmail，但結果不明。請到社團 Gmail 的寄件備份確認，不要重寄。</Callout>}
          {draft.status === "in_review" && draft.mode !== "review" && <p className="text-table text-text-muted">已送公關長審核，核准後就會寄出。</p>}
        </div>
        {open && !editing && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-4 py-2.5">
            {draft.mode === "submit" ? (
              <Button variant="primary" size="sm" icon={<IconCheck size={12} />} loading={busy} onClick={() => void submit()}>
                {busy ? "送出中…" : "送公關長審核"}
              </Button>
            ) : canSend ? (
              <Button variant="primary" size="sm" icon={<IconSend size={12} />} loading={busy} onClick={() => setConfirmSend(true)}>
                {busy ? "寄送中…" : draft.approved ? "寄出" : "核准並寄出"}
              </Button>
            ) : null}
            {draft.mode === "review" && draft.status === "in_review" && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => setRejecting(true)}>退回</Button>
            )}
            <Button variant="secondary" size="sm" icon={<IconEdit size={12} />} disabled={busy} onClick={() => { setEditing(true); setExpanded(true); }}>編輯</Button>
            <Button variant="secondary" size="sm" icon={<IconClock size={12} />} disabled={busy} onClick={() => setCollapsed(true)}>稍後再確認</Button>
            <Button variant="ghost" size="sm" icon={<IconRefresh size={12} />} disabled={busy} onClick={() => void regenerate()} title="廠商或活動資料改過時，用試算表最新資料重寫（要重新核准）">
              用最新資料重寫
            </Button>
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => void approveAndSend()}
        title="核准並寄出這封信？"
        description={<>寄給 {draft.to.join("、")}。主旨：{draft.subject}。寄出後無法收回。</>}
        confirmLabel="核准並寄出"
        busy={busy}
      />
      <Dialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title={`退回「${draft.vendorName}」的信`}
        description="寫一句原因，組員會在待辦看到。"
        footer={
          <>
            <Button onClick={() => setRejecting(false)} disabled={busy}>取消</Button>
            <Button variant="primary" onClick={() => void reject()} loading={busy} disabled={!note.trim() || note.trim().length > 200}>退回</Button>
          </>
        }
      >
        <Field label="退回原因">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="例如：請補上活動日期" />}</Field>
      </Dialog>
    </li>
  );
}
