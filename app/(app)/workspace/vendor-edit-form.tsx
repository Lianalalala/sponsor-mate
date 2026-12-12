"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// 「廠商」頁點進一家廠商後的修改表單（12/12）。跟首頁 Agent 的修改確認卡共用 /api/vendors：
// 先檢查（列出改前→改後），確認後才寫進①。

interface Initial {
  id: string;
  name: string;
  email: string;
  phone: string;
  contactPerson: string;
  note: string;
  stopContact: boolean;
}
type Change = { column: string; before: string; after: string };

async function post(body: object) {
  const res = await fetch("/api/vendors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

export default function VendorEditForm({ initial }: { initial: Initial }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const patch = () => {
    const p: Record<string, string | boolean> = {};
    for (const key of ["name", "email", "phone", "contactPerson", "note"] as const) if (form[key] !== initial[key]) p[key] = form[key];
    if (form.stopContact !== initial.stopContact) p.stopContact = form.stopContact;
    return p;
  };

  async function run(action: "preview_update" | "update") {
    const p = patch();
    if (Object.keys(p).length === 0) { setMessage({ tone: "error", text: "沒有要修改的內容。" }); return; }
    setBusy(true);
    setMessage(null);
    try {
      const data = await post({ action, id: initial.id, patch: p });
      if (action === "preview_update") setChanges(data.preview.changes);
      else { setMessage({ tone: "ok", text: "已修改。" }); setChanges(null); setOpen(false); router.refresh(); }
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mb-4 flex items-center gap-3">
        <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-line-strong bg-white px-4 py-2 text-sm hover:bg-cream">修改這家廠商</button>
        {message && <p role="status" className="text-sm text-[#1E6B3A]">{message.text}</p>}
      </div>
    );
  }

  const input = (key: "name" | "email" | "phone" | "contactPerson" | "note", label: string) => (
    <label className="block text-sm">
      {label}
      <input value={form[key]} onChange={(e) => { setForm({ ...form, [key]: e.target.value }); setChanges(null); }}
        className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2" />
    </label>
  );

  return (
    <section className="mb-6 rounded-xl border border-line bg-white px-5 py-4">
      <h2 className="font-medium">修改 {initial.id}</h2>
      <form onSubmit={(e) => { e.preventDefault(); void run(changes ? "update" : "preview_update"); }} className="mt-3 grid gap-3 sm:grid-cols-2">
        {input("name", "廠商名稱")}
        {input("email", "Email")}
        {input("phone", "電話")}
        {input("contactPerson", "聯絡窗口")}
        {input("note", "備註")}
        <label className="flex items-center gap-2 text-sm sm:pt-6">
          <input type="checkbox" checked={form.stopContact} onChange={(e) => { setForm({ ...form, stopContact: e.target.checked }); setChanges(null); }} />
          廠商主動要求停止聯絡
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button type="submit" disabled={busy} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
            {busy ? "處理中…" : changes ? "確認修改" : "檢查"}
          </button>
          <button type="button" onClick={() => { setOpen(false); setForm(initial); setChanges(null); setMessage(null); }} className="px-3 text-sm text-ink-muted">取消</button>
        </div>
      </form>
      {changes && (
        <ul className="mt-3 space-y-1 rounded-lg bg-field px-3 py-2 text-sm">
          {changes.map((c) => <li key={c.column}><span className="text-ink-muted">{c.column}：</span><span className="text-ink-faint line-through">{c.before || "（空白）"}</span> → <span className="font-medium">{c.after || "（空白）"}</span></li>)}
        </ul>
      )}
      {message && <p role={message.tone === "error" ? "alert" : "status"} className={`mt-3 rounded-lg px-3 py-2 text-sm ${message.tone === "error" ? "bg-[#FBECEA]" : "bg-[#E7F5EC]"}`}>{message.text}</p>}
    </section>
  );
}
