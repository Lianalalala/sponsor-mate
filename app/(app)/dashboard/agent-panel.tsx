"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, startTransition, use, useEffect, useRef, useState } from "react";

import AssignmentCard from "@/components/assistant/assignment-card";
import CreateEventCard, { type CreatedEvent } from "@/components/assistant/create-event-card";
import DraftCard from "@/components/assistant/draft-card";
import type { DraftCardData } from "@/lib/agent/cards";
import type { AssignmentCard as AssignmentCardData } from "@/lib/agent/assignment-tools";
import { GuideCards, ImportDoneNotice } from "@/components/assistant/home-guide";
import { resumeMessage } from "@/lib/agent/create-event-card";
import { importDoneCount, type HomeEmptyState } from "@/lib/agent/home-empty";
import { askFromQuery } from "@/lib/tasks/ask";
import { mergeStep, splitLines, type StepView } from "@/lib/agent/stream-parse";
import { restoreTurns, saveTurns } from "@/lib/agent/chat-storage";
import type { SummaryChip } from "@/lib/tasks/summary";
import { TASK_CHANGING_STATUSES, type DraftStatus } from "@/lib/tasks/status";
import { Badge, Button, ButtonLink, Callout, Card, cn, IconArrowRight, IconCheck, IconClose, IconSend, SectionLabel, Spinner } from "@/components/ui";

// 首頁 Agent 對話框（12/12 第一版，版面參考 Attio 首頁；M8 起公關長與組員都用這一頁）。
// ?ask=<文字>：從待辦「請 Agent 擬稿」、⌘K 指令面板帶過來，進來後自動送出一次，再從網址拿掉。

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
  /** Agent 這一輪做了哪些事（工具步驟，M6 P1） */
  steps?: StepView[];
  /** 從 sessionStorage 還原的信件卡片：只存 ID，顯示時重新向伺服器讀（卡片狀態以伺服器為準） */
  draftIds?: string[];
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

const SUGGESTIONS: Record<"pr_lead" | "member", string[]> = {
  pr_lead: [
    "這學期有哪些活動？",
    "有哪些已核准、還沒寄出的邀約信？",
    "幫最近的活動寫邀約信給還沒聯絡的廠商",
    "把還沒分配的廠商平均分給大家",
    "今天還能寄幾封信？",
  ],
  member: [
    "分配給我的廠商有哪些？",
    "幫我寫邀約信給還沒聯絡的廠商",
    "我的信有哪些還沒寄出？",
  ],
};

export default function AgentPanel({ greeting, emptyState, role, storageKey, summary }: {
  greeting: string; emptyState: Promise<HomeEmptyState>; role: "pr_lead" | "member";
  /** sessionStorage 的 key（依登入者區分；伺服器端算好的雜湊，不含 email） */
  storageKey: string;
  /** 今日摘要（程式算好的數字，M6 P1） */
  summary?: Promise<SummaryChip[]>;
}) {
  const router = useRouter();
  // 卡片寫入後（寄出、送審、分配、建立活動）重新讀伺服器資料：側邊欄待辦徽章、「完成設定」清單、今日摘要才會跟著更新（12/16 G3）。
  // 包在 transition 裡，已經顯示的內容不會先變回骨架；對話存在 client state，不受影響。
  const refreshServerData = () => startTransition(() => router.refresh());
  const onDraftChanged = (status: DraftStatus) => { if (TASK_CHANGING_STATUSES.includes(status)) refreshServerData(); };
  const [turns, setTurns] = useState<Turn[]>([]);
  const [live, setLive] = useState<{ text: string; steps: StepView[] } | null>(null);
  // 換頁不清空對話（M6 P1）：存在 sessionStorage（只在這個瀏覽器分頁，關掉就清掉；不存資料庫，D-038）
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const saved = restoreTurns<Turn>(storageKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 只在第一次掛上時從 sessionStorage（外部儲存）還原一次
    if (saved.length) setTurns(saved);
  }, [storageKey]);
  // 空的對話不寫（第一次掛上時 turns 還是空的，不能把剛要還原的內容蓋掉）
  useEffect(() => { if (restored.current && turns.length > 0) saveTurns(storageKey, turns); }, [storageKey, turns]);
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
  // ?ask=…：自動送出一次（StrictMode 下 effect 會跑兩次，用 ref 擋掉第二次），然後從網址拿掉，重新整理不會重送
  const ask = askFromQuery(searchParams.get("ask"));
  const asked = useRef(false);
  useEffect(() => {
    if (!ask || asked.current) return;
    asked.current = true;
    startTransition(() => router.replace("/dashboard", { scroll: false }));
    void send(ask, undefined, restoreTurns<Turn>(storageKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, busy]);

  /** base：要接在哪段對話後面（從 ?ask 進來時，state 還沒還原完，直接用 sessionStorage 的內容） */
  async function send(text: string, note?: string, base: Turn[] = turns) {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...base, { role: "user", content, note }];
    setTurns(next);
    setDraft("");
    setError("");
    setBusy(true);
    setLive({ text: "", steps: [] });
    let streamedText = "";
    let steps: StepView[] = [];
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turns: next.map(({ role, content }) => ({ role, content })) }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Agent 暫時沒辦法回答，請稍後再試。");
      }
      // 串流：文字逐字出現、工具步驟即時更新；最後的 done 帶卡片（卡片內容由伺服器從 Neon 讀）
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      let data: Record<string, unknown> | null = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parsed = splitLines(rest, value);
        rest = parsed.rest;
        for (const raw of parsed.events) {
          const event = raw as { type: string; text?: string; id?: string; state?: StepView["state"]; label?: string; reply?: Record<string, unknown>; message?: string };
          if (event.type === "text" && event.text) streamedText += event.text;
          else if (event.type === "step" && event.id && event.state && event.label) steps = mergeStep(steps, { id: event.id, state: event.state, label: event.label });
          else if (event.type === "done" && event.reply) data = event.reply;
          else if (event.type === "error") throw new Error(event.message ?? "Agent 暫時沒辦法回答，請稍後再試。");
        }
        setLive({ text: streamedText, steps });
      }
      if (!data) throw new Error("Agent 的回答中斷了，請再試一次。");
      setTurns([...next, {
        role: "assistant", content: String(data.text ?? ""), links: data.links as Turn["links"], drafts: data.drafts as Turn["drafts"],
        vendors: data.vendors as Turn["vendors"], vendorUpdates: data.vendorUpdates as Turn["vendorUpdates"],
        createEvent: (data.createEvent as Turn["createEvent"]) ?? null, assignments: data.assignments as Turn["assignments"], steps,
        // 接續訊息不再當成「原本的要求」，避免建立第二個活動後又重複一次
        resumeFor: note ? "" : content,
      }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLive(null);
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
                  {turn.steps && turn.steps.length > 0 && <Steps steps={turn.steps} />}
                  <p className="whitespace-pre-wrap text-body leading-relaxed text-text">{turn.content}</p>
                  {turn.createEvent && (
                    <CreateEventCard
                      onCreated={(event: CreatedEvent) => {
                        refreshServerData();
                        void send(resumeMessage(event, turn.resumeFor ?? ""), `已建立活動「${event.name}」`);
                      }}
                    />
                  )}
                  {turn.assignments && turn.assignments.length > 0 && (
                    <ul className="space-y-3">{turn.assignments.map((a, j) => <AssignmentCard key={`${a.eventId}-${j}`} card={a} onDone={refreshServerData} />)}</ul>
                  )}
                  {turn.vendorUpdates && turn.vendorUpdates.length > 0 && (
                    <ul className="space-y-3">{turn.vendorUpdates.map((u) => <VendorUpdateCard key={u.id} update={u} />)}</ul>
                  )}
                  {turn.vendors && turn.vendors.length > 0 && (
                    <ul className="space-y-3">{turn.vendors.map((v) => <VendorCard key={v.id + v.name} vendor={v} onAdded={refreshServerData} />)}</ul>
                  )}
                  {turn.drafts && turn.drafts.length > 0 && (
                    <ul className="space-y-3">{turn.drafts.map((d) => <DraftCard key={d.id} draft={d} onChanged={onDraftChanged} />)}</ul>
                  )}
                  {turn.draftIds && turn.draftIds.length > 0 && (
                    <ul className="space-y-3">{turn.draftIds.map((id) => <RestoredDraft key={id} draftId={id} onChanged={onDraftChanged} />)}</ul>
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
          {busy && live && (
            <li className="space-y-3" aria-live="polite">
              {live.steps.length > 0 && <Steps steps={live.steps} />}
              {live.text ? (
                <p className="whitespace-pre-wrap text-body leading-relaxed text-text">{live.text}</p>
              ) : live.steps.length === 0 ? (
                <p className="flex items-center gap-2 text-table text-text-muted" role="status"><Spinner />Agent 正在想…</p>
              ) : null}
            </li>
          )}
          <div ref={endRef} />
        </ol>
      )}

      <div className={empty ? "" : "sticky bottom-0 bg-canvas pt-2 pb-4"}>
        {error && <Callout tone="error" className="mb-2">{error}</Callout>}
        {summary && (
          <Suspense fallback={null}>
            <SummaryChips summary={summary} disabled={busy} onAsk={(prompt) => void send(prompt)} />
          </Suspense>
        )}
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
              {SUGGESTIONS[role].map((s) => (
                <Button key={s} variant="secondary" size="sm" onClick={() => void send(s)} disabled={busy} className="rounded-full">
                  {s}
                </Button>
              ))}
            </div>
            <p className="mt-6 text-caption text-text-faint">Agent 可以查資料、幫你寫邀約信草稿；每一封信都要由你在卡片上確認後才會寄出或送審。</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** 今日摘要：程式算好的數字，點了送出對應的指令給 Agent */
function SummaryChips({ summary, disabled, onAsk }: { summary: Promise<SummaryChip[]>; disabled: boolean; onAsk: (prompt: string) => void }) {
  const chips = use(summary);
  if (chips.length === 0) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5" aria-label="今日摘要">
      <span className="text-caption text-text-faint">今天</span>
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          disabled={disabled}
          onClick={() => onAsk(c.prompt)}
          className="inline-flex h-6 items-center rounded-control border border-border bg-canvas px-2 text-caption tabular-nums text-text-muted hover:border-border-strong hover:text-text focus-visible:outline-2 focus-visible:outline-rose disabled:opacity-50"
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

/** Agent 這一輪做了哪些事：✓ 完成、⋯ 執行中、✕ 沒有完成 */
function Steps({ steps }: { steps: StepView[] }) {
  return (
    <ul className="space-y-1 rounded-control border border-border bg-surface px-3 py-2 text-table text-text-muted" aria-label="Agent 的步驟">
      {steps.map((s) => (
        <li key={s.id} className="flex items-center gap-2">
          {s.state === "running" ? <Spinner /> : s.state === "done" ? <IconCheck size={12} className="text-green-dot" /> : <IconClose size={12} className="text-red-dot" />}
          <span className={s.state === "running" ? "text-text" : undefined}>{s.label}{s.state === "running" ? "…" : ""}</span>
        </li>
      ))}
    </ul>
  );
}

/** 還原的信件卡片：重新向伺服器讀目前狀態（權限也由伺服器再檢查） */
function RestoredDraft({ draftId, onChanged }: { draftId: string; onChanged: (status: DraftStatus) => void }) {
  const [card, setCard] = useState<DraftCardData | null | "gone">(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/mail-drafts/card", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftId }) })
      .then(async (res) => (res.ok ? ((await res.json()).card as DraftCardData) : "gone" as const))
      .catch(() => "gone" as const)
      .then((c) => { if (alive) setCard(c); });
    return () => { alive = false; };
  }, [draftId]);
  if (card === "gone") return null;
  if (!card) return <li><Card className="flex items-center gap-2 px-4 py-3 text-table text-text-muted"><Spinner />讀取信件卡片…</Card></li>;
  return <DraftCard draft={card} onChanged={onChanged} />;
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
function VendorCard({ vendor, onAdded }: { vendor: VendorProposal; onAdded: () => void }) {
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
      onAdded();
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
