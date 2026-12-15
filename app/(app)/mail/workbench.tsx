"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { Badge, Button, Callout, Card, CardBody, CardHeader, IconChevronDown, IconChevronRight, IconPlus, IconRefresh, IconSearch, IconSend, IconSparkle, Input, Label, ProgressBar, StatusChip, Textarea, cn } from "@/components/ui";
import { Checkbox } from "@/components/ui/client";

interface Vendor {
  id: string;
  name: string;
  email: string | null;
  contactPerson: string | null;
  stopContact: boolean;
}
interface Draft {
  id: string;
  vendorId: string;
  revision: number;
  approved: boolean;
  invalidated: boolean;
  to: string[];
  subject: string;
  body: string;
  attachments: string[];
  /** 最新一次寄送作業的狀態；沒寄過是 null */
  sendStatus: "sending" | "sent" | "failed" | "unknown" | null;
}

async function post(url: string, body: object) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

export default function MailWorkbench({ eventId, vendors, drafts }: { eventId: string; vendors: Vendor[]; drafts: Draft[] }) {
  const router = useRouter();
  const drafted = useMemo(() => new Set(drafts.map((d) => d.vendorId)), [drafts]);
  const vendorById = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number; failed: string[] } | null>(null);
  const [showPicker, setShowPicker] = useState(drafts.length === 0);
  // F3：重新讀資料（router.refresh）包在 transition 裡；新資料回來前按鈕維持載入中，不會先恢復可按
  const [refreshing, startRefresh] = useTransition();
  const running = (progress !== null && progress.done < progress.total) || refreshing;

  const candidates = vendors.filter((v) => !drafted.has(v.id) && (query === "" || v.name.toLowerCase().includes(query.toLowerCase())));
  const pickable = candidates.filter((v) => !v.stopContact);

  async function generate() {
    const ids = [...picked];
    setProgress({ done: 0, total: ids.length, failed: [] });
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      try {
        await post("/api/mail-drafts/generate", { eventId, vendorId: ids[i] });
      } catch (e) {
        failed.push(`${vendorById.get(ids[i])?.name ?? ids[i]}：${(e as Error).message}`);
      }
      setProgress({ done: i + 1, total: ids.length, failed: [...failed] });
    }
    setPicked(new Set());
    setShowPicker(false);
    startRefresh(() => router.refresh());
  }

  const approvedCount = drafts.filter((d) => d.approved).length;

  return (
    <div className="mt-5 space-y-5">
      <Card>
        <CardHeader
          className={cn(!showPicker && !progress && "border-b-0")}
          title="選擇要邀請的廠商"
          description={showPicker ? "Agent 會讀企劃書和每家廠商的資料，各寫一封客製邀約信。要求停止聯絡的廠商不能選；沒有 Email 的可以寫草稿，但不能用系統寄出。" : undefined}
          actions={!showPicker ? <Button size="sm" icon={<IconPlus />} onClick={() => setShowPicker(true)}>再加廠商</Button> : undefined}
        />
        <CardBody className={cn(!showPicker && !progress && "hidden")}>
        {showPicker && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <IconSearch className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-faint" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋廠商名稱" aria-label="搜尋廠商名稱" className="pl-8" />
              </div>
              <Button onClick={() => setPicked(new Set([...picked, ...pickable.map((v) => v.id)]))}>
                全選目前列表（{pickable.length}）
              </Button>
              {picked.size > 0 && (
                <Button variant="ghost" onClick={() => setPicked(new Set())}>清除</Button>
              )}
            </div>
            <ul className="mt-3 max-h-72 divide-y divide-border overflow-y-auto rounded-card border border-border">
              {candidates.length === 0 && <li className="px-3 py-3 text-table text-text-muted">沒有符合的廠商（已經有草稿的不會出現在這裡）。</li>}
              {candidates.map((v) => (
                <li key={v.id}>
                  <label className={cn("flex h-9 items-center gap-3 px-3 text-table", v.stopContact ? "text-text-faint" : "cursor-pointer text-text hover:bg-surface")}>
                    <Checkbox
                      disabled={v.stopContact || running}
                      checked={picked.has(v.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(v.id);
                        else next.delete(v.id);
                        setPicked(next);
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate">{v.name}</span>
                    {v.stopContact ? (
                      <StatusChip status="do_not_contact" label="要求停止聯絡" />
                    ) : v.email ? (
                      <span className="truncate text-caption text-text-muted">{v.email}</span>
                    ) : (
                      <Badge tone="orange">沒有 Email</Badge>
                    )}
                  </label>
                </li>
              ))}
            </ul>
            <Button
              variant="primary"
              className="mt-3"
              icon={<IconSparkle />}
              onClick={() => void generate()}
              loading={running}
              disabled={picked.size === 0}
            >
              為 {picked.size} 家廠商寫邀約信
            </Button>
          </>
        )}
        {progress && (
          <div className={cn("text-table text-text", showPicker && "mt-4")}>
            <p className="tabular-nums">{running ? `Agent 正在寫第 ${progress.done + 1}／${progress.total} 封…（請不要關閉頁面）` : `完成 ${progress.total - progress.failed.length}／${progress.total} 封`}</p>
            <ProgressBar className="mt-2" value={Math.round((progress.done / Math.max(progress.total, 1)) * 100)} label="邀約信撰寫進度" />
            {progress.failed.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-red-fg">{progress.failed.map((f) => <li key={f}>{f}</li>)}</ul>
            )}
          </div>
        )}
        </CardBody>
      </Card>

      <section>
        <h2 className="text-heading font-semibold text-text tabular-nums">草稿（{drafts.length}）<span className="ml-2 text-table font-normal text-text-muted">已核准 {approvedCount}</span></h2>
        {drafts.length === 0 ? (
          <p className="mt-2 text-table text-text-muted">還沒有草稿。</p>
        ) : (
          <ul className="mt-2 divide-y divide-border rounded-card border border-border bg-canvas">
            {drafts.map((d) => <DraftCard key={`${d.id}-${d.revision}`} draft={d} vendor={vendorById.get(d.vendorId)} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function DraftCard({ draft, vendor }: { draft: Draft; vendor: Vendor | undefined }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [working, setBusy] = useState(false);
  // F3：動作完成後重新讀資料的期間也算忙碌，按鈕維持轉圈，直到新資料換上
  const [refreshing, startRefresh] = useTransition();
  const busy = working || refreshing;
  const [error, setError] = useState("");
  const dirty = subject !== draft.subject || body !== draft.body;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      startRefresh(() => router.refresh());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const [notice, setNotice] = useState("");
  async function send() {
    if (!window.confirm(`確定要寄出給 ${draft.to.join("、")}？寄出後無法收回。`)) return;
    await run(async () => {
      const result = await post("/api/mail-send", { draftId: draft.id, revision: draft.revision, requestId: crypto.randomUUID() });
      setNotice(result.status === "sent" ? "已寄出。" : "已呼叫 Gmail，但結果不明。請到社團 Gmail 的寄件備份確認，不要重寄。");
    });
  }

  const status = draft.sendStatus === "sent"
    ? <StatusChip status="sent" />
    : draft.sendStatus === "unknown" || draft.sendStatus === "sending"
      ? <StatusChip status="unknown" />
      : draft.approved
    ? <StatusChip status="approved" />
    : draft.invalidated
      ? <Badge tone="orange" dot>修改後要重新核准</Badge>
      : <StatusChip status="draft" label="待核准" />;

  return (
    <li>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-3 px-4 py-2.5 text-left hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-rose">
        <span className="text-text-faint" aria-hidden="true">{open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-text">{vendor?.name ?? draft.vendorId}</span>
          <span className="block truncate text-table text-text-muted">{draft.subject}</span>
        </span>
        {draft.to.length === 0 && <Badge tone="orange">沒有 Email</Badge>}
        {status}
      </button>
      {open && (
        <div className="space-y-3 border-t border-border bg-surface px-4 py-4">
          <p className="text-table text-text-muted">
            收件人：{draft.to.join("、") || "（沒有 Email）"}・附件：{draft.attachments.length ? `企劃書 ${draft.attachments.join("、")}` : "無"}・第 {draft.revision} 版
          </p>
          {error && <Callout tone="error">{error}</Callout>}
          {notice && <Callout tone="success">{notice}</Callout>}
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${draft.id}-subject`}>主旨</Label>
            <Input id={`${draft.id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${draft.id}-body`}>內文</Label>
            <Textarea id={`${draft.id}-body`} value={body} onChange={(e) => setBody(e.target.value)} rows={16} />
          </div>
          <div className="flex flex-wrap gap-2">
            {dirty ? (
              <>
                <Button variant="primary" loading={busy} onClick={() => void run(() => post("/api/mail-drafts/save", { draftId: draft.id, revision: draft.revision, subject, body }))}>
                  {busy ? "儲存中…" : draft.approved ? "儲存修改（要重新核准）" : "儲存修改"}
                </Button>
                <Button variant="ghost" onClick={() => { setSubject(draft.subject); setBody(draft.body); }}>還原</Button>
              </>
            ) : draft.sendStatus === "sent" ? (
              <>
                <p className="self-center text-table text-green-fg">這封信已寄出。</p>
                <Button loading={busy} onClick={() => void run(async () => { await post("/api/mail-send/writeback", { draftId: draft.id }); setNotice("已寫進往來紀錄與信件紀錄。"); })}
                  title="寄出後會自動寫進往來紀錄與信件紀錄；沒寫進去時按這裡重試（不會重寄信）">
                  {busy ? "寫入中…" : "補寫往來紀錄"}
                </Button>
              </>
            ) : draft.sendStatus === "unknown" || draft.sendStatus === "sending" ? (
              <Callout tone="warning" className="w-full">上次寄送結果不明。請到社團 Gmail 的寄件備份確認有沒有寄出，不要重寄。</Callout>
            ) : draft.approved ? (
              <>
              <Button variant="primary" icon={<IconSend />} loading={busy} disabled={draft.to.length === 0} onClick={() => void send()}>
                {busy ? "寄送中…" : "寄出這一封"}
              </Button>
              <RegenerateButton busy={busy} run={() => run(() => post("/api/mail-drafts/regenerate", { draftId: draft.id, revision: draft.revision }))} />
              </>
            ) : (
              <Button variant="primary" loading={busy} disabled={draft.to.length === 0} onClick={() => void run(() => post("/api/mail-drafts/approve", { draftId: draft.id, revision: draft.revision }))}>
                {busy ? "核准中…" : "核准這一封"}
              </Button>
            )}
            {!dirty && !draft.approved && draft.sendStatus !== "sent" && draft.sendStatus !== "unknown" && draft.sendStatus !== "sending" && (
              <RegenerateButton busy={busy} run={() => run(() => post("/api/mail-drafts/regenerate", { draftId: draft.id, revision: draft.revision }))} />
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function RegenerateButton({ busy, run }: { busy: boolean; run: () => void }) {
  return (
    <Button icon={<IconRefresh />} disabled={busy} onClick={run} title="廠商或活動資料改過時，用試算表最新資料重寫（要重新核准）">
      用最新資料重寫
    </Button>
  );
}
