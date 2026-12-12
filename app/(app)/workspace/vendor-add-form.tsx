"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// 「廠商」頁的手動新增（12/12）。跟首頁 Agent 的確認卡共用 /api/vendors：先預覽檢查，確認後才寫進①。

interface Preview {
  id: string;
  name: string;
  email: string;
  similar: { id: string; name: string }[];
}

const EMPTY = { name: "", email: "", phone: "", contactPerson: "", industry: "", note: "" };

async function post(body: object) {
  const res = await fetch("/api/vendors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

export default function VendorAddForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => { setForm({ ...form, [key]: e.target.value }); setPreview(null); };

  async function run(action: "preview" | "add") {
    setBusy(true);
    setMessage(null);
    try {
      const data = await post({ action, ...form });
      if (action === "preview") setPreview(data.preview);
      else {
        setMessage({ tone: "ok", text: `已新增「${data.vendor.name}」（${data.vendor.id}）。` });
        setForm(EMPTY);
        setPreview(null);
        router.refresh();
      }
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mb-4 flex items-center gap-3">
        <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover">＋ 新增廠商</button>
        {message && <p role="status" className="text-sm text-[#1E6B3A]">{message.text}</p>}
      </div>
    );
  }

  const field = (key: keyof typeof EMPTY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm">
      {label}
      <input value={form[key]} onChange={set(key)} {...props} className="mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2" />
    </label>
  );

  return (
    <section className="mb-6 rounded-xl border border-line bg-white px-5 py-4">
      <h2 className="font-medium">新增廠商</h2>
      <p className="mt-1 text-sm text-ink-muted">會先檢查有沒有跟①既有廠商重複，確認後才寫進社團資料庫。</p>
      <form onSubmit={(e) => { e.preventDefault(); void run(preview ? "add" : "preview"); }} className="mt-3 grid gap-3 sm:grid-cols-2">
        {field("name", "廠商名稱（必填）", { required: true, maxLength: 100 })}
        {field("email", "Email", { type: "email", maxLength: 254 })}
        {field("phone", "電話", { maxLength: 50 })}
        {field("contactPerson", "聯絡窗口", { maxLength: 50 })}
        {field("industry", "產業類別", { maxLength: 50 })}
        {field("note", "備註", { maxLength: 300 })}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button type="submit" disabled={busy || !form.name.trim()} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
            {busy ? "處理中…" : preview ? `確認新增（${preview.id}）` : "檢查"}
          </button>
          <button type="button" onClick={() => { setOpen(false); setPreview(null); setMessage(null); }} className="px-3 text-sm text-ink-muted">取消</button>
        </div>
      </form>
      {preview && preview.similar.length > 0 && (
        <p className="mt-3 rounded-lg bg-[#FFF3D6] px-3 py-2 text-sm text-[#8A5A00]">
          ①裡有名稱相似的廠商：{preview.similar.map((s) => `${s.name}（${s.id}）`).join("、")}。確定不是同一家再按確認新增。
        </p>
      )}
      {preview && preview.similar.length === 0 && <p className="mt-3 text-sm text-[#1E6B3A]">沒有重複，可以新增，ID 會是 {preview.id}。</p>}
      {message && <p role={message.tone === "error" ? "alert" : "status"} className={`mt-3 rounded-lg px-3 py-2 text-sm ${message.tone === "error" ? "bg-[#FBECEA]" : "bg-[#E7F5EC]"}`}>{message.text}</p>}
    </section>
  );
}
