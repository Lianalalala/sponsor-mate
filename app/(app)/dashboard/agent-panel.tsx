"use client";

import Link from "next/link";
import { Fragment, Suspense, use, useEffect, useRef, useState } from "react";

import CreateEventCard, { type CreatedEvent } from "@/components/assistant/create-event-card";
import { resumeMessage } from "@/lib/agent/create-event-card";
import type { HomeEmptyState } from "@/lib/agent/home-empty";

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
];

export default function AgentPanel({ greeting, emptyState }: { greeting: string; emptyState: Promise<HomeEmptyState> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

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
        createEvent: data.createEvent ?? null,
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
    <div className={`mx-auto flex w-full max-w-3xl flex-col px-4 sm:px-8 ${empty ? "pt-[12vh]" : "min-h-screen pt-8"}`}>
      {empty && <h1 className="mb-6 text-[26px] font-medium text-ink">{greeting}</h1>}

      {!empty && (
        <ol className="flex-1 space-y-5 pb-6">
          {turns.map((turn, i) => (
            <li key={i} className={turn.role === "user" ? "flex justify-end" : ""}>
              {turn.role === "user" && turn.note ? (
                <p className="w-full text-center text-xs text-ink-faint">{turn.note}</p>
              ) : turn.role === "user" ? (
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-rose-soft px-4 py-2.5 text-ink">{turn.content}</p>
              ) : (
                <div className="space-y-3">
                  <p className="whitespace-pre-wrap leading-relaxed text-ink">{turn.content}</p>
                  {turn.createEvent && (
                    <CreateEventCard
                      onCreated={(event: CreatedEvent) => void send(resumeMessage(event, turn.resumeFor ?? ""), `已建立活動「${event.name}」`)}
                    />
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
                        <Link key={link.href} href={link.href} className="rounded-lg border border-line-strong bg-white px-3 py-1.5 text-sm text-rose-strong hover:bg-cream">
                          {link.label} →
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
          {busy && <li className="text-ink-muted" role="status">Agent 正在處理…（寫邀約信會比較久）</li>}
          <div ref={endRef} />
        </ol>
      )}

      <div className={empty ? "" : "sticky bottom-0 bg-cream pb-6"}>
        {error && <p role="alert" className="mb-2 rounded-lg bg-[#FBECEA] px-3 py-2 text-sm">{error}</p>}
        <form
          onSubmit={(e) => { e.preventDefault(); void send(draft); }}
          className="rounded-2xl border border-line-strong bg-white px-4 pt-3 pb-2 shadow-sm focus-within:border-rose"
        >
          <label htmlFor="agent-input" className="sr-only">跟 Agent 說要做什麼</label>
          <textarea
            id="agent-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); }
            }}
            rows={empty ? 3 : 2}
            placeholder="跟 Agent 說要做什麼，例如：幫耶誕舞會寫邀約信給全家"
            className="block w-full resize-none bg-transparent text-[15px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
          />
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-ink-faint">Enter 送出・Shift＋Enter 換行</span>
            <button type="submit" disabled={busy || !draft.trim()} className="rounded-lg bg-rose-strong px-4 py-1.5 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-50">
              送出
            </button>
          </div>
        </form>

        {empty && (
          <div className="mt-6">
            <Suspense fallback={null}>
              <EmptyStateEntries emptyState={emptyState} onCreateEvent={openCreateEvent} />
            </Suspense>
            <p className="mb-2 text-[13px] font-medium text-ink-faint">可以這樣問</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => void send(s)} disabled={busy}
                  className="rounded-full border border-line bg-white px-3 py-1.5 text-sm text-ink hover:border-rose hover:bg-cream disabled:opacity-50">
                  {s}
                </button>
              ))}
            </div>
            <p className="mt-6 text-xs text-ink-faint">Agent 可以查資料、幫你寫邀約信草稿；核准和寄出都要由你在邀約信頁逐封確認。</p>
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

  if (state === "later") {
    return (
      <li className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-muted">
        「{draft.vendorName}」的信已留在待核准。<Link href={mailHref} className="text-rose-strong underline-offset-4 hover:underline">之後到邀約信頁處理</Link>
        <button type="button" onClick={() => setState("open")} className="ml-2 text-ink-faint hover:text-ink">打開</button>
      </li>
    );
  }

  return (
    <li className="overflow-hidden rounded-xl border border-line-strong bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-field px-4 py-2.5 text-sm">
        <span className="font-medium text-ink">{draft.vendorName}</span>
        <span className="text-ink-faint">・{draft.eventName}</span>
        <span className="ml-auto">
          {state === "sent" ? <Tag tone="ok">已寄出</Tag>
            : state === "unknown" ? <Tag tone="warn">寄送結果待確認</Tag>
            : draft.approved ? <Tag tone="ok">已核准</Tag> : <Tag tone="rose">待核准</Tag>}
        </span>
      </div>
      <div className="space-y-2 px-4 py-3 text-sm">
        <p className="text-ink-muted">收件人：{canSend ? draft.to.join("、") : "（沒有 Email）"}・附件：{draft.attachments.length ? `企劃書 ${draft.attachments.join("、")}` : "無"}</p>
        {editing ? (
          <>
            <label className="block">
              <span className="text-xs text-ink-muted">主旨</span>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2" />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">內文</span>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2 leading-relaxed" />
            </label>
            <div className="flex gap-2">
              <button type="button" disabled={busy || !subject.trim() || !body.trim()} onClick={() => void saveEdit()} className="rounded-lg bg-rose-strong px-4 py-1.5 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
                {busy ? "儲存中…" : draft.approved ? "儲存（要重新核准）" : "儲存"}
              </button>
              <button type="button" disabled={busy} onClick={() => { setEditing(false); setSubject(draft.subject); setBody(draft.body); }} className="px-3 text-sm text-ink-muted">取消</button>
            </div>
          </>
        ) : (
          <>
            <p className="font-medium text-ink">{draft.subject}</p>
            <p className={`whitespace-pre-wrap leading-relaxed text-ink ${expanded ? "" : "line-clamp-6"}`}>{draft.body}</p>
            <button type="button" onClick={() => setExpanded(!expanded)} className="text-xs text-ink-muted hover:text-ink">{expanded ? "收起" : "看完整內容"}</button>
          </>
        )}
        {error && <p role="alert" className="rounded-lg bg-[#FBECEA] px-3 py-2">{error}</p>}
        {state === "unknown" && <p className="rounded-lg bg-[#FFF3D6] px-3 py-2 text-[#8A5A00]">已呼叫 Gmail，但結果不明。請到社團 Gmail 的寄件備份確認，不要重寄。</p>}
      </div>
      {state === "open" && !editing && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5">
          {canSend ? (
            <button type="button" disabled={busy} onClick={() => void approveAndSend()} className="rounded-lg bg-rose-strong px-4 py-1.5 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
              {busy ? "寄送中…" : draft.approved ? "寄出" : "核准並寄出"}
            </button>
          ) : (
            <span className="text-sm text-[#8A5A00]">沒有 Email，不能用系統寄出</span>
          )}
          <button type="button" disabled={busy} onClick={() => { setEditing(true); setExpanded(true); }} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream disabled:opacity-60">修改</button>
          <button type="button" disabled={busy} onClick={() => setState("later")} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream disabled:opacity-60">稍後處理</button>
          <button type="button" disabled={busy} onClick={() => void regenerate()} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream disabled:opacity-60" title="廠商或活動資料改過時，用試算表最新資料重寫（要重新核准）">用最新資料重寫</button>
          <Link href={mailHref} className="ml-auto text-sm text-ink-muted hover:text-ink">邀約信頁 →</Link>
        </div>
      )}
    </li>
  );
}

// 首頁空狀態入口：廠商名單空 → 匯入資料；活動紀錄空 → 建立活動；都有資料就不顯示
function EmptyStateEntries({ emptyState, onCreateEvent }: { emptyState: Promise<HomeEmptyState>; onCreateEvent: () => void }) {
  const { showImport, showCreateEvent } = use(emptyState);
  if (!showImport && !showCreateEvent) return null;
  return (
    <div className="mb-6 rounded-xl border border-line bg-white px-4 py-4">
      <p className="text-sm font-medium text-ink">先把資料準備好</p>
      <ul className="mt-3 space-y-2 text-sm">
        {showImport && (
          <li className="flex flex-wrap items-center gap-3">
            <span className="flex-1 text-ink-muted">廠商名單還是空的。把以前的廠商資料匯進來，Agent 才能幫你寫信。</span>
            <Link href="/import" className="rounded-lg bg-rose-strong px-3 py-1.5 font-medium text-white hover:bg-rose-hover">匯入資料</Link>
          </li>
        )}
        {showCreateEvent && (
          <li className="flex flex-wrap items-center gap-3">
            <span className="flex-1 text-ink-muted">活動紀錄還是空的。上傳企劃書建立這學期的活動。</span>
            <button type="button" onClick={onCreateEvent} className="rounded-lg bg-rose-strong px-3 py-1.5 font-medium text-white hover:bg-rose-hover">建立活動</button>
          </li>
        )}
      </ul>
    </div>
  );
}

function Tag({ tone, children }: { tone: "ok" | "warn" | "rose"; children: React.ReactNode }) {
  const cls = tone === "ok" ? "bg-[#E7F5EC] text-[#1E6B3A]" : tone === "warn" ? "bg-[#FFF3D6] text-[#8A5A00]" : "bg-rose-soft text-rose-strong";
  return <span className={`rounded px-2 py-0.5 text-xs ${cls}`}>{children}</span>;
}

// 新增廠商確認卡：按「確認新增」才寫進①（伺服器端會用最新的①再檢查一次重複）。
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

  if (state === "cancelled") return <li className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-muted">已取消新增「{vendor.name}」。</li>;
  const rows: [string, string][] = [
    ["Email", vendor.email || "（沒有）"], ["電話", vendor.phone], ["聯絡窗口", vendor.contactPerson], ["產業類別", vendor.industry], ["備註", vendor.note],
  ];
  return (
    <li className="overflow-hidden rounded-xl border border-line-strong bg-white">
      <div className="flex items-center gap-2 border-b border-line bg-field px-4 py-2.5 text-sm">
        <span className="font-medium text-ink">新增廠商：{vendor.name}</span>
        <span className="ml-auto">{state === "added" ? <Tag tone="ok">已新增 {addedId}</Tag> : <Tag tone="rose">待確認</Tag>}</span>
      </div>
      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 px-4 py-3 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => (<Fragment key={k}><dt className="text-ink-muted">{k}</dt><dd className="text-ink">{v}</dd></Fragment>))}
      </dl>
      {vendor.similar.length > 0 && (
        <p className="mx-4 mb-3 rounded-lg bg-[#FFF3D6] px-3 py-2 text-sm text-[#8A5A00]">
          廠商名單裡有名稱相似的廠商：{vendor.similar.map((s) => `${s.name}（${s.id}）`).join("、")}。確定不是同一家再新增。
        </p>
      )}
      {error && <p role="alert" className="mx-4 mb-3 rounded-lg bg-[#FBECEA] px-3 py-2 text-sm">{error}</p>}
      {state === "open" && (
        <div className="flex gap-2 border-t border-line px-4 py-2.5">
          <button type="button" disabled={busy} onClick={() => void confirm()} className="rounded-lg bg-rose-strong px-4 py-1.5 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
            {busy ? "新增中…" : "確認新增"}
          </button>
          <button type="button" disabled={busy} onClick={() => setState("cancelled")} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream">取消</button>
        </div>
      )}
    </li>
  );
}

// 修改廠商確認卡：列出改前→改後，按「確認修改」才寫進①（伺服器端會重讀那一列再檢查一次）。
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

  if (state === "cancelled") return <li className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-muted">已取消修改「{update.name}」。</li>;
  return (
    <li className="overflow-hidden rounded-xl border border-line-strong bg-white">
      <div className="flex items-center gap-2 border-b border-line bg-field px-4 py-2.5 text-sm">
        <span className="font-medium text-ink">修改廠商：{update.name}（{update.id}）</span>
        <span className="ml-auto">{state === "done" ? <Tag tone="ok">已修改</Tag> : <Tag tone="rose">待確認</Tag>}</span>
      </div>
      <ul className="space-y-1 px-4 py-3 text-sm">
        {update.changes.map((c) => (
          <li key={c.column}><span className="text-ink-muted">{c.column}：</span><span className="text-ink-faint line-through">{c.before || "（空白）"}</span> → <span className="font-medium text-ink">{c.after || "（空白）"}</span></li>
        ))}
      </ul>
      {error && <p role="alert" className="mx-4 mb-3 rounded-lg bg-[#FBECEA] px-3 py-2 text-sm">{error}</p>}
      {state === "open" && (
        <div className="flex gap-2 border-t border-line px-4 py-2.5">
          <button type="button" disabled={busy} onClick={() => void confirm()} className="rounded-lg bg-rose-strong px-4 py-1.5 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">{busy ? "修改中…" : "確認修改"}</button>
          <button type="button" disabled={busy} onClick={() => setState("cancelled")} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream">取消</button>
        </div>
      )}
    </li>
  );
}
