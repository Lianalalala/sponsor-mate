"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, Suspense, use, useEffect, useRef, useState } from "react";

import AssignmentCard from "@/components/assistant/assignment-card";
import CreateEventCard, { type CreatedEvent } from "@/components/assistant/create-event-card";
import type { AssignmentCard as AssignmentCardData } from "@/lib/agent/assignment-tools";
import { GuideCards, ImportDoneNotice } from "@/components/assistant/home-guide";
import { resumeMessage } from "@/lib/agent/create-event-card";
import { importDoneCount, type HomeEmptyState } from "@/lib/agent/home-empty";
import {
  Badge, Button, ButtonLink, Callout, Card, cn, Field, IconArrowRight, IconEdit, IconFile, IconRefresh, IconSend, Input,
  SectionLabel, Spinner, StatusChip, Textarea, type StatusKey,
} from "@/components/ui";

// 首頁 Agent 對話框（12/12 第一版，版面參考 Attio 首頁）。對話只存在這個頁面，重新整理就清空。

interface DraftCardData {
  id: string;
  eventId: string;
  eventName: string;
  revision: number;
  vendorName: string;
  to: string[];
  subject: string;
  body: string;
  attachments: string[];
  approved: boolean;
  sendStatus: "sending" | "sent" | "failed" | "unknown" | null;
}
interface VendorProposal {
  id: string;
  name: string;
  email: string;
  phone: string;
  contactPerson: string;
  industry: string;
  note: string;
  method: string;
  similar: { id: string; name: string }[];
}
interface Turn {
  role: "user" | "assistant";
  content: string;
  links?: { label: string; href: string }[];
  drafts?: DraftCardData[];
  vendors?: VendorProposal[];
  vendorUpdates?: VendorUpdateProposal[];
  /** 建立活動卡片（沒有活動、或使用者要建立活動時出現） */
  createEvent?: { reason: "no_events" | "requested" } | null;
  /** 觸發這張卡片的使用者訊息：建立成功後帶給 Agent，讓它接著做（對話不存資料庫，D-038） */
  resumeFor?: string;
  /** 建立活動後自動送出的接續訊息：畫面上只顯示成小字 */
  note?: string;
  /** 分配確認卡（M7） */
  assignments?: AssignmentCardData[];
}
interface VendorUpdateProposal {
  id: string;
  name: string;
  patch: Record<string, string | boolean>;
  changes: { column: string; before: string; after: string }[];
}

async function post(url: string, body: object) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

const SUGGESTIONS = [
  "這學期有哪些活動？",
  "有哪些已核准、還沒寄出的邀約信？",
  "幫最近的活動寫邀約信給還沒聯絡的廠商",
  "今天還能寄幾封信？",
  "把還沒分配的廠商平均分給大家",
];

export default function AgentPanel({ greeting, emptyState }: { greeting: string; emptyState: Promise<HomeEmptyState> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // 側邊欄「問 Agent」等入口帶 ?focus=agent 進來時，直接把游標放進輸入框
  const searchParams = useSearchParams();
  const focusAgent = searchParams.get("focus") === "agent";
  // 匯入完成導回首頁（/dashboard?from=import&created=N）：顯示不呼叫 AI 的訊息
  const importDone = importDoneCount(searchParams.get("from"), searchParams.get("created"));

  useEffect(() => { if (focusAgent) inputRef.current?.focus(); }, [focusAgent]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, busy]);

  async function send(text: string, note?: string) {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user", content, note }];
    setTurns(next);
    setDraft("");
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turns: next.map(({ role, content }) => ({ role, content })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Agent 暫時沒辦法回答，請稍後再試。");
      setTurns([...next, {
        role: "assistant", content: data.text, links: data.links, drafts: data.drafts, vendors: data.vendors, vendorUpdates: data.vendorUpdates,
        createEvent: data.createEvent ?? null, assignments: data.assignments,
        // 接續訊息不再當成「原本的要求」，避免建立第二個活動後又重複一次
        resumeFor: note ? "" : content,
      }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const empty = turns.length === 0;

  // 首頁「建立活動」入口：直接在對話裡放一張建立活動卡片，不呼叫 AI、不跳到活動頁
  function openCreateEvent() {
    if (busy) return;
    setError("");
    setTurns([
      ...turns,
      { role: "user", content: "我要建立活動" },
      { role: "assistant", content: "上傳活動企劃書，我會先幫你整理活動資料，你確認後按「建立活動」。", createEvent: { reason: "requested" }, resumeFor: "" },
    ]);
  }

  return (
    <div className={cn("mx-auto flex w-full max-w-3xl flex-col px-4 sm:px-6", empty ? "pt-[12vh]" : "min-h-[calc(100vh-3rem)] pt-6")}>
      {empty && <h2 className="mb-4 text-display font-semibold text-text">{greeting}</h2>}
      {importDone !== null && <div className={empty ? "mb-4" : "mb-5"}><ImportDoneNotice count={importDone} onCreateEvent={openCreateEvent} /></div>}

      {!empty && (
        <ol className="flex-1 space-y-5 pb-6">
          {turns.map((turn, i) => (
            <li key={i} className={turn.role === "user" ? "flex justify-end" : ""}>
              {turn.role === "user" && turn.note ? (
                <p className="w-full text-center text-caption text-text-faint">{turn.note}</p>
              ) : turn.role === "user" ? (
                <p className="max-w-[85%] whitespace-pre-wrap rounded-card bg-subtle px-3 py-2 text-body text-text">{turn.content}</p>
              ) : (
                <div className="space-y-3">
                  <p className="whitespace-pre-wrap text-body leading-relaxed text-text">{turn.content}</p>
                  {turn.createEvent && (
                    <CreateEventCard
                      onCreated={(event: CreatedEvent) => void send(resumeMessage(event, turn.resumeFor ?? ""), `已建立活動「${event.name}」`)}
                    />
                  )}
                  {turn.assignments && turn.assignments.length > 0 && (
                    <ul className="space-y-3">{turn.assignments.map((a, j) => <AssignmentCard key={`${a.eventId}-${j}`} card={a} />)}</ul>
                  )}
                  {turn.vendorUpdates && turn.vendorUpdates.length > 0 && (
                    <ul className="space-y-3">{turn.vendorUpdates.map((u) => <VendorUpdateCard key={u.id} update={u} />)}</ul>
                  )}
                  {turn.vendors && turn.vendors.length > 0 && (
                    <ul className="space-y-3">{turn.vendors.map((v) => <VendorCard key={v.id + v.name} vendor={v} />)}</ul>
                  )}
                  {turn.drafts && turn.drafts.length > 0 && (
                    <ul className="space-y-3">{turn.drafts.map((d) => <DraftCard key={d.id} draft={d} />)}</ul>
                  )}
                  {turn.links && turn.links.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {turn.links.map((link) => (
                        <ButtonLink key={link.href} href={link.href} variant="secondary" size="sm">
                          {link.label}
                          <IconArrowRight size={12} />
                        </ButtonLink>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
          {busy && (
            <li className="flex items-center gap-2 text-table text-text-muted" role="status">
              <Spinner />
              Agent 正在處理…（寫邀約信會比較久）
            </li>
          )}
          <div ref={endRef} />
        </ol>
      )}

      <div className={empty ? "" : "sticky bottom-0 bg-canvas pt-2 pb-4"}>
        {error && <Callout tone="error" className="mb-2">{error}</Callout>}
        <form
          onSubmit={(e) => { e.preventDefault(); void send(draft); }}
          className="rounded-card border border-border bg-canvas px-3 pt-2.5 pb-2 shadow-sm focus-within:border-rose focus-within:ring-2 focus-within:ring-rose-soft"
        >
          <label htmlFor="agent-input" className="sr-only">跟 Agent 說要做什麼</label>
          <textarea
            id="agent-input"
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); }
            }}
            rows={empty ? 3 : 2}
            placeholder="跟 Agent 說要做什麼，例如：幫耶誕舞會寫邀約信給全家"
            className="block w-full resize-none bg-transparent text-body leading-relaxed text-text outline-none placeholder:text-text-faint"
          />
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-caption text-text-faint">Enter 送出・Shift＋Enter 換行</span>
            <Button type="submit" variant="primary" size="sm" icon={<IconSend size={12} />} disabled={busy || !draft.trim()}>
              送出
            </Button>
          </div>
        </form>

        {empty && (
          <div className="mt-6">
            <Suspense fallback={null}>
              <EmptyStateEntries emptyState={emptyState} onCreateEvent={openCreateEvent} />
            </Suspense>
            <SectionLabel className="mb-2">可以這樣問</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <Button key={s} variant="secondary" size="sm" onClick={() => void send(s)} disabled={busy} className="rounded-full">
                  {s}
                </Button>
              ))}
            </div>
            <p className="mt-6 text-caption text-text-faint">Agent 可以查資料、幫你寫邀約信草稿；核准和寄出都要由你在邀約信頁逐封確認。</p>
          </div>
        )}
      </div>
    </div>
  );
}

// 對話裡的信件卡片。按「核准並寄出」＝公關長看過這一版、逐封核准後寄出（走現有的核准與寄出 API，寄前檢核照跑）。
function DraftCard({ draft: initial }: { draft: DraftCardData }) {
  const [draft, setDraft] = useState(initial);
  const [state, setState] = useState<"open" | "later" | "sent" | "unknown">(
    draft.sendStatus === "sent" ? "sent" : draft.sendStatus === "unknown" || draft.sendStatus === "sending" ? "unknown" : "open",
  );
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mailHref = `/mail?event=${encodeURIComponent(draft.eventId)}`;
  const canSend = draft.to.length > 0;

  // 在卡片裡直接改信：存成新版本（跟邀約信頁同一個 API），改過的信要重新核准
  async function saveEdit() {
    setBusy(true);
    setError("");
    try {
      const r = await post("/api/mail-drafts/save", { draftId: draft.id, revision: draft.revision, subject, body });
      const changed = r.revision !== draft.revision;
      setDraft({ ...draft, revision: r.revision, subject: subject.trim(), body: body.trim(), approved: changed ? false : draft.approved });
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    setBusy(true);
    setError("");
    try {
      const r = await post("/api/mail-drafts/regenerate", { draftId: draft.id, revision: draft.revision });
      setDraft({ ...draft, revision: r.revision, subject: r.subject, body: r.body, to: r.to, attachments: r.attachments, approved: false });
      setSubject(r.subject);
      setBody(r.body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function approveAndSend() {
    if (!window.confirm(`確定要寄出給 ${draft.to.join("、")}？\n主旨：${draft.subject}\n寄出後無法收回。`)) return;
    setBusy(true);
    setError("");
    try {
      if (!draft.approved) await post("/api/mail-drafts/approve", { draftId: draft.id, revision: draft.revision });
      const result = await post("/api/mail-send", { draftId: draft.id, revision: draft.revision, requestId: crypto.randomUUID() });
      setState(result.status === "sent" ? "sent" : "unknown");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const chip: { status: StatusKey; label?: string } =
    state === "sent" ? { status: "sent" }
      : state === "unknown" ? { status: initial.sendStatus === "sending" ? "sending" : "unknown" }
      : initial.sendStatus === "failed" ? { status: "failed" }
      : draft.approved ? { status: "approved" } : { status: "draft", label: "待核准" };

  if (state === "later") {
    return (
      <li>
        <Card className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-table text-text-muted">
          <span>「{draft.vendorName}」的信已留在待核准。</span>
          <Link href={mailHref} className="text-text underline underline-offset-4 hover:text-text-muted">之後到邀約信頁處理</Link>
          <Button variant="ghost" size="sm" onClick={() => setState("open")}>打開</Button>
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
          <StatusChip status={chip.status} label={chip.label} className="ml-auto" />
        </div>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-table">
            <dt className="text-text-muted">收件人</dt>
            <dd className="break-words text-text">{canSend ? draft.to.join("、") : "（沒有 Email）"}</dd>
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
          {editing ? (
            <div className="space-y-3 border-t border-border pt-3">
              <Field label="主旨">
                {(p) => <Input {...p} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />}
              </Field>
              <Field label="內文">
                {(p) => <Textarea {...p} value={body} onChange={(e) => setBody(e.target.value)} rows={14} />}
              </Field>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" disabled={busy || !subject.trim() || !body.trim()} onClick={() => void saveEdit()}>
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
          {state === "unknown" && <Callout tone="warning">已呼叫 Gmail，但結果不明。請到社團 Gmail 的寄件備份確認，不要重寄。</Callout>}
        </div>
        {state === "open" && !editing && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-4 py-2.5">
            {canSend ? (
              <Button variant="primary" size="sm" icon={<IconSend size={12} />} disabled={busy} onClick={() => void approveAndSend()}>
                {busy ? "寄送中…" : draft.approved ? "寄出" : "核准並寄出"}
              </Button>
            ) : (
              <span className="text-table text-orange-fg">沒有 Email，不能用系統寄出</span>
            )}
            <Button variant="secondary" size="sm" icon={<IconEdit size={12} />} disabled={busy} onClick={() => { setEditing(true); setExpanded(true); }}>修改</Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setState("later")}>稍後處理</Button>
            <Button variant="secondary" size="sm" icon={<IconRefresh size={12} />} disabled={busy} onClick={() => void regenerate()} title="廠商或活動資料改過時，用試算表最新資料重寫（要重新核准）">用最新資料重寫</Button>
            <Link href={mailHref} className="ml-auto inline-flex items-center gap-1 text-table text-text-muted hover:text-text">
              邀約信頁 <IconArrowRight size={12} />
            </Link>
          </div>
        )}
      </Card>
    </li>
  );
}

// 首頁新使用者引導：活動紀錄、廠商名單空的時候，在輸入框下方顯示引導卡（M6）
function EmptyStateEntries({ emptyState, onCreateEvent }: { emptyState: Promise<HomeEmptyState>; onCreateEvent: () => void }) {
  const state = use(emptyState);
  if (!state.showImport && !state.showCreateEvent) return null;
  return <div className="mb-6"><GuideCards state={state} onCreateEvent={onCreateEvent} /></div>;
}

/** 確認卡外框：標頭（標題＋狀態）＋內容＋底部按鈕列 */
function ConfirmCard({ title, status, children, footer }: { title: React.ReactNode; status: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <li>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          <span className="text-body font-medium text-text">{title}</span>
          <span className="ml-auto">{status}</span>
        </div>
        {children}
        {footer && <div className="flex gap-2 border-t border-border bg-surface px-4 py-2.5">{footer}</div>}
      </Card>
    </li>
  );
}

function CancelledNote({ children }: { children: React.ReactNode }) {
  return (
    <li>
      <Card className="px-4 py-3 text-table text-text-muted">{children}</Card>
    </li>
  );
}

// 新增廠商確認卡：按「確認新增」才寫進廠商名單（伺服器端會用最新的廠商名單再檢查一次重複）。
function VendorCard({ vendor }: { vendor: VendorProposal }) {
  const [state, setState] = useState<"open" | "added" | "cancelled">("open");
  const [addedId, setAddedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const result = await post("/api/vendors", {
        action: "add", name: vendor.name, email: vendor.email, phone: vendor.phone,
        contactPerson: vendor.contactPerson, industry: vendor.industry, note: vendor.note,
      });
      setAddedId(result.vendor.id);
      setState("added");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (state === "cancelled") return <CancelledNote>已取消新增「{vendor.name}」。</CancelledNote>;
  const rows: [string, string][] = [
    ["Email", vendor.email || "（沒有）"], ["電話", vendor.phone], ["聯絡窗口", vendor.contactPerson], ["產業類別", vendor.industry], ["備註", vendor.note],
  ];
  return (
    <ConfirmCard
      title={`新增廠商：${vendor.name}`}
      status={state === "added" ? <Badge tone="green" dot>已新增 {addedId}</Badge> : <Badge tone="yellow" dot>待確認</Badge>}
      footer={state === "open" && (
        <>
          <Button variant="primary" size="sm" disabled={busy} onClick={() => void confirm()}>{busy ? "新增中…" : "確認新增"}</Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setState("cancelled")}>取消</Button>
        </>
      )}
    >
      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 px-4 py-3 text-table">
        {rows.filter(([, v]) => v).map(([k, v]) => (<Fragment key={k}><dt className="text-text-muted">{k}</dt><dd className="text-text">{v}</dd></Fragment>))}
      </dl>
      {vendor.similar.length > 0 && (
        <Callout tone="warning" className="mx-4 mb-3">
          廠商名單裡有名稱相似的廠商：{vendor.similar.map((s) => `${s.name}（${s.id}）`).join("、")}。確定不是同一家再新增。
        </Callout>
      )}
      {error && <Callout tone="error" className="mx-4 mb-3">{error}</Callout>}
    </ConfirmCard>
  );
}

// 修改廠商確認卡：列出改前→改後，按「確認修改」才寫進廠商名單（伺服器端會重讀那一列再檢查一次）。
function VendorUpdateCard({ update }: { update: VendorUpdateProposal }) {
  const [state, setState] = useState<"open" | "done" | "cancelled">("open");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await post("/api/vendors", { action: "update", id: update.id, patch: update.patch });
      setState("done");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (state === "cancelled") return <CancelledNote>已取消修改「{update.name}」。</CancelledNote>;
  return (
    <ConfirmCard
      title={`修改廠商：${update.name}（${update.id}）`}
      status={state === "done" ? <Badge tone="green" dot>已修改</Badge> : <Badge tone="yellow" dot>待確認</Badge>}
      footer={state === "open" && (
        <>
          <Button variant="primary" size="sm" disabled={busy} onClick={() => void confirm()}>{busy ? "修改中…" : "確認修改"}</Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setState("cancelled")}>取消</Button>
        </>
      )}
    >
      <ul className="space-y-1 px-4 py-3 text-table">
        {update.changes.map((c) => (
          <li key={c.column}>
            <span className="text-text-muted">{c.column}：</span>
            <span className="text-text-faint line-through">{c.before || "（空白）"}</span>
            <span className="text-text-faint"> → </span>
            <span className="font-medium text-text">{c.after || "（空白）"}</span>
          </li>
        ))}
      </ul>
      {error && <Callout tone="error" className="mx-4 mb-3">{error}</Callout>}
    </ConfirmCard>
  );
}
