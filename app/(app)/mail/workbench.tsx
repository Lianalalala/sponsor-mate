"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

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
  const running = progress !== null && progress.done < progress.total;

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
    router.refresh();
  }

  const approvedCount = drafts.filter((d) => d.approved).length;

  return (
    <div className="mt-6 space-y-6">
      <section className="rounded-xl border border-line bg-white px-5 py-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-medium">選擇要邀請的廠商</h2>
          {!showPicker && (
            <button type="button" onClick={() => setShowPicker(true)} className="ml-auto rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream">
              再加廠商
            </button>
          )}
        </div>
        {showPicker && (
          <>
            <p className="mt-1 text-sm text-ink-muted">Agent 會讀企劃書和每家廠商的資料，各寫一封客製邀約信。要求停止聯絡的廠商不能選；沒有 Email 的可以寫草稿，但不能用系統寄出。</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋廠商名稱" className="min-w-0 flex-1 rounded-lg border border-line-strong bg-field px-3 py-2 text-sm" />
              <button type="button" onClick={() => setPicked(new Set([...picked, ...pickable.map((v) => v.id)]))} className="rounded-lg border border-line-strong px-3 py-2 text-sm hover:bg-cream">
                全選目前列表（{pickable.length}）
              </button>
              {picked.size > 0 && (
                <button type="button" onClick={() => setPicked(new Set())} className="px-2 text-sm text-ink-muted">清除</button>
              )}
            </div>
            <ul className="mt-3 max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {candidates.length === 0 && <li className="px-3 py-3 text-sm text-ink-muted">沒有符合的廠商（已經有草稿的不會出現在這裡）。</li>}
              {candidates.map((v) => (
                <li key={v.id}>
                  <label className={`flex items-center gap-3 px-3 py-2 text-sm ${v.stopContact ? "text-ink-faint" : "cursor-pointer hover:bg-cream"}`}>
                    <input
                      type="checkbox"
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
                      <span className="text-xs">要求停止聯絡</span>
                    ) : v.email ? (
                      <span className="truncate text-xs text-ink-muted">{v.email}</span>
                    ) : (
                      <span className="text-xs text-[#8A5A00]">沒有 Email</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => void generate()}
              disabled={picked.size === 0 || running}
              className="mt-4 rounded-lg bg-rose-strong px-5 py-2.5 font-medium text-white hover:bg-rose-hover disabled:opacity-60"
            >
              為 {picked.size} 家廠商寫邀約信
            </button>
          </>
        )}
        {progress && (
          <div className="mt-4 text-sm">
            <p>{running ? `Agent 正在寫第 ${progress.done + 1}／${progress.total} 封…（請不要關閉頁面）` : `完成 ${progress.total - progress.failed.length}／${progress.total} 封`}</p>
            <div className="mt-2 h-1.5 rounded bg-line"><div className="h-1.5 rounded bg-rose" style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }} /></div>
            {progress.failed.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-[#B4361F]">{progress.failed.map((f) => <li key={f}>{f}</li>)}</ul>
            )}
          </div>
        )}
      </section>

      <section>
        <h2 className="font-medium">草稿（{drafts.length}）<span className="ml-2 text-sm font-normal text-ink-muted">已核准 {approvedCount}</span></h2>
        {drafts.length === 0 ? (
          <p className="mt-3 text-ink-muted">還沒有草稿。</p>
        ) : (
          <ul className="mt-3 space-y-3">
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = subject !== draft.subject || body !== draft.body;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      router.refresh();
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
    ? <span className="rounded bg-[#E7F5EC] px-2 py-0.5 text-xs text-[#1E6B3A]">已寄出</span>
    : draft.sendStatus === "unknown" || draft.sendStatus === "sending"
      ? <span className="rounded bg-[#FFF3D6] px-2 py-0.5 text-xs text-[#8A5A00]">寄送結果待確認</span>
      : draft.approved
    ? <span className="rounded bg-[#E7F5EC] px-2 py-0.5 text-xs text-[#1E6B3A]">已核准</span>
    : draft.invalidated
      ? <span className="rounded bg-[#FFF3D6] px-2 py-0.5 text-xs text-[#8A5A00]">修改後要重新核准</span>
      : <span className="rounded bg-rose-soft px-2 py-0.5 text-xs text-rose-strong">待核准</span>;

  return (
    <li className="rounded-xl border border-line bg-white">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate">{vendor?.name ?? draft.vendorId}</span>
          <span className="block truncate text-sm text-ink-muted">{draft.subject}</span>
        </span>
        {draft.to.length === 0 && <span className="text-xs text-[#8A5A00]">沒有 Email</span>}
        {status}
        <span className="text-ink-faint">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-4 py-4">
          <p className="text-sm text-ink-muted">
            收件人：{draft.to.join("、") || "（沒有 Email）"}・附件：{draft.attachments.length ? `企劃書 ${draft.attachments.join("、")}` : "無"}・第 {draft.revision} 版
          </p>
          {error && <p role="alert" className="rounded-lg bg-[#FBECEA] px-3 py-2 text-sm">{error}</p>}
          {notice && <p role="status" className="rounded-lg bg-[#E7F5EC] px-3 py-2 text-sm">{notice}</p>}
          <label className="block text-sm">
            主旨
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2" />
          </label>
          <label className="block text-sm">
            內文
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={16} className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2 leading-relaxed" />
          </label>
          <div className="flex flex-wrap gap-2">
            {dirty ? (
              <>
                <button type="button" disabled={busy} onClick={() => void run(() => post("/api/mail-drafts/save", { draftId: draft.id, revision: draft.revision, subject, body }))} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
                  {busy ? "儲存中…" : draft.approved ? "儲存修改（要重新核准）" : "儲存修改"}
                </button>
                <button type="button" onClick={() => { setSubject(draft.subject); setBody(draft.body); }} className="px-3 text-sm text-ink-muted">還原</button>
              </>
            ) : draft.sendStatus === "sent" ? (
              <>
                <p className="text-sm text-[#1E6B3A]">這封信已寄出。</p>
                <button type="button" disabled={busy} onClick={() => void run(async () => { await post("/api/mail-send/writeback", { draftId: draft.id }); setNotice("已寫進往來紀錄（③④）。"); })}
                  title="寄出後會自動寫進③④；沒寫進去時按這裡重試（不會重寄信）" className="rounded-lg border border-line-strong px-3 py-2 text-sm hover:bg-cream disabled:opacity-60">
                  {busy ? "寫入中…" : "補寫往來紀錄"}
                </button>
              </>
            ) : draft.sendStatus === "unknown" || draft.sendStatus === "sending" ? (
              <p className="text-sm text-[#8A5A00]">上次寄送結果不明。請到社團 Gmail 的寄件備份確認有沒有寄出，不要重寄。</p>
            ) : draft.approved ? (
              <>
              <button type="button" disabled={busy || draft.to.length === 0} onClick={() => void send()} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
                {busy ? "寄送中…" : "寄出這一封"}
              </button>
              <RegenerateButton busy={busy} run={() => run(() => post("/api/mail-drafts/regenerate", { draftId: draft.id, revision: draft.revision }))} />
              </>
            ) : (
              <button type="button" disabled={busy || draft.to.length === 0} onClick={() => void run(() => post("/api/mail-drafts/approve", { draftId: draft.id, revision: draft.revision }))} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
                {busy ? "核准中…" : "核准這一封"}
              </button>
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
    <button type="button" disabled={busy} onClick={run} title="廠商或活動資料改過時，用試算表最新資料重寫（要重新核准）"
      className="rounded-lg border border-line-strong px-3 py-2 text-sm hover:bg-cream disabled:opacity-60">
      用最新資料重寫
    </button>
  );
}
