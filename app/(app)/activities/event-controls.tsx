"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { missingRequired, proposalSizeError } from "@/lib/events/form-check";

const STATUSES = ["籌備中", "招商中", "招商結束", "活動結束"] as const;
const input = "mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2 placeholder:text-ink-faint focus:border-rose focus:outline-none";

async function send(url: string, body: FormData | object) {
  const res = await fetch(url, {
    method: "POST",
    ...(body instanceof FormData ? { body } : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

export function StatusSelect({ eventId, status }: { eventId: string; status: string }) {
  const router = useRouter();
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-xs text-[#B4361F]">{error}</span>}
      <select
        value={value}
        disabled={busy}
        aria-label="活動狀態"
        onChange={async (e) => {
          const next = e.target.value;
          const prev = value;
          setValue(next);
          setBusy(true);
          setError("");
          try {
            await send("/api/events/status", { eventId, status: next });
            router.refresh();
          } catch (err) {
            setValue(prev);
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-lg border border-line-strong bg-field px-2 py-1 text-sm"
      >
        {STATUSES.map((s) => <option key={s}>{s}</option>)}
      </select>
    </span>
  );
}

type Found = { name: boolean; date: boolean; deadline: boolean };
const EMPTY = { name: "", date: "", deadline: "", status: "籌備中", summary: "", needs: "" };

/**
 * 建立活動（12/11 Liana 定）：一開始只有「上傳企劃書」。AI 讀完才出現欄位，
 * 企劃書裡找得到的先填好；找不到的標出來請人補。活動簡介、合作需求不給人填，直接用 AI 整理的。
 */
export function CreateEventForm() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState(EMPTY);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "create">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ name: string; proposalLink: string } | null>(null);
  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setValues({ ...values, [key]: e.target.value });

  async function readProposal(next: File) {
    const tooLarge = proposalSizeError(next.size);
    if (tooLarge) return setError(tooLarge);
    setFile(next);
    setError("");
    setDone(null);
    setBusy("read");
    try {
      const form = new FormData();
      form.set("proposal", next);
      const facts = await send("/api/events/read-proposal", form);
      setValues({ ...EMPTY, name: facts.name ?? "", date: facts.date ?? "", deadline: facts.deadline ?? "", summary: facts.summary ?? "", needs: facts.needs ?? "" });
      setFound({ name: Boolean(facts.name), date: Boolean(facts.date), deadline: Boolean(facts.deadline) });
    } catch (err) {
      // AI 讀不了也可以繼續：欄位全部打開讓人填，建立時伺服器會再試著讀一次
      setValues(EMPTY);
      setFound({ name: false, date: false, deadline: false });
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function create() {
    if (!file) return setError("請上傳企劃書");
    setError("");
    setBusy("create");
    try {
      const form = new FormData();
      form.set("proposal", file);
      for (const [k, v] of Object.entries(values)) form.set(k, v);
      const data = await send("/api/events", form);
      setDone(data.event);
      setFile(null);
      setFound(null);
      setValues(EMPTY);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  const missing = (ok: boolean | undefined, text: string) =>
    ok ? null : <span className="mt-1 block text-xs text-[#8A5A00]">{text}</span>;

  return (
    <div className="mt-3 space-y-4 rounded-xl border border-line bg-white px-5 py-5">
      {done && (
        <p role="status" className="rounded-lg bg-[#E7F5EC] px-4 py-3 text-sm text-[#1E6B3A]">
          已建立「{done.name}」，企劃書存在社團雲端的「最強一人公關部」資料夾。
          <a href={done.proposalLink} target="_blank" rel="noopener noreferrer" className="ml-1 underline">查看企劃書</a>
        </p>
      )}
      {error && <p role="alert" className="rounded-lg bg-[#FBECEA] px-4 py-3 text-sm">{error}</p>}

      <div>
        <label className={`inline-block cursor-pointer rounded-lg px-5 py-2.5 font-medium ${file ? "border border-line-strong bg-white text-sm text-ink hover:bg-cream" : "bg-rose-strong text-white hover:bg-rose-hover"}`}>
          {busy === "read" ? "AI 正在讀企劃書…" : file ? `重新上傳（目前：${file.name}）` : "上傳企劃書"}
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            disabled={busy !== ""}
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) void readProposal(next);
              e.target.value = "";
            }}
          />
        </label>
        {!file && <p className="mt-2 text-xs text-ink-muted">PDF，最大 4 MB。AI 會讀企劃書，整理好活動資料，你只要確認。</p>}
      </div>

      {found && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm sm:col-span-2">
              活動名稱 <span className="text-rose-strong">*</span>
              <input value={values.name} onChange={set("name")} maxLength={60} className={input} />
              {missing(found.name || values.name !== "", "企劃書裡沒找到活動名稱，請填上")}
            </label>
            <label className="block text-sm">
              活動日期 <span className="text-rose-strong">*</span>
              <input type="date" value={values.date} onChange={set("date")} className={input} />
              {missing(found.date || values.date !== "", "企劃書裡沒找到活動日期，請填上")}
            </label>
            <label className="block text-sm">
              招商截止日
              <input type="date" value={values.deadline} onChange={set("deadline")} className={input} />
              {missing(found.deadline || values.deadline !== "", "企劃書裡沒寫招商截止日，有的話請補上（過了就不再建議催信）")}
            </label>
            <label className="block text-sm">
              活動狀態
              <select value={values.status} onChange={set("status")} className={input}>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
          </div>
          {(values.summary || values.needs) && (
            <details className="rounded-lg bg-cream px-4 py-3 text-sm">
              <summary className="cursor-pointer text-ink-muted">AI 從企劃書整理的活動簡介與合作需求（會寫進社團資料庫）</summary>
              {values.summary && <p className="mt-3 whitespace-pre-wrap"><span className="text-ink-muted">活動簡介：</span>{values.summary}</p>}
              {values.needs && <p className="mt-2 whitespace-pre-wrap"><span className="text-ink-muted">合作需求：</span>{values.needs}</p>}
            </details>
          )}
          <button type="button" onClick={() => void create()} disabled={busy !== "" || missingRequired(values).length > 0} className="rounded-lg bg-rose-strong px-5 py-2.5 font-medium text-white hover:bg-rose-hover disabled:opacity-60">
            {busy === "create" ? "建立中…" : "建立活動"}
          </button>
        </>
      )}
    </div>
  );
}

interface EditableEvent {
  id: string;
  name: string;
  date: string;
  deadline: string;
  summary: string;
  needs: string;
  proposalVersion: string;
}

/** 編輯活動：改名稱、日期、截止日、簡介、合作需求；可以上傳新版企劃書（AI 重讀後更新簡介與合作需求，存檔前可再改） */
export function EditEvent({ event }: { event: EditableEvent }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ name: event.name, date: event.date, deadline: event.deadline, summary: event.summary, needs: event.needs });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [error, setError] = useState("");
  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues({ ...values, [key]: e.target.value });

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-line-strong px-3 py-1 text-sm hover:bg-cream">
        編輯
      </button>
    );
  }

  async function readNew(next: File) {
    const tooLarge = proposalSizeError(next.size);
    if (tooLarge) return setError(tooLarge);
    setFile(next);
    setError("");
    setBusy("read");
    try {
      const form = new FormData();
      form.set("proposal", next);
      const facts = await send("/api/events/read-proposal", form);
      setValues((v) => ({ ...v, summary: facts.summary || v.summary, needs: facts.needs || v.needs }));
    } catch (err) {
      setError(`${(err as Error).message}（新版企劃書還是會存，只是簡介和合作需求沒更新）`);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setError("");
    setBusy("save");
    try {
      const form = new FormData();
      form.set("eventId", event.id);
      for (const [k, v] of Object.entries(values)) form.set(k, v);
      if (file) form.set("proposal", file);
      await send("/api/events/update", form);
      setOpen(false);
      setFile(null);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mt-3 w-full space-y-3 rounded-lg bg-cream px-4 py-4">
      {error && <p role="alert" className="rounded-lg bg-[#FBECEA] px-3 py-2 text-sm">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm sm:col-span-3">
          活動名稱
          <input value={values.name} onChange={set("name")} maxLength={60} className={input} />
        </label>
        <label className="block text-sm">
          活動日期
          <input type="date" value={values.date} onChange={set("date")} className={input} />
        </label>
        <label className="block text-sm">
          招商截止日
          <input type="date" value={values.deadline} onChange={set("deadline")} className={input} />
        </label>
        <div className="text-sm">
          企劃書（目前 {event.proposalVersion || "無"}）
          <label className="mt-1 block cursor-pointer rounded-lg border border-line-strong bg-white px-3 py-2 text-center hover:bg-field">
            {busy === "read" ? "AI 正在讀新版…" : file ? `新版：${file.name}` : "上傳新版企劃書"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              disabled={busy !== ""}
              onChange={(e) => {
                const next = e.target.files?.[0];
                if (next) void readNew(next);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <label className="block text-sm sm:col-span-3">
          活動簡介
          <textarea value={values.summary} onChange={set("summary")} rows={3} maxLength={2000} className={input} />
        </label>
        <label className="block text-sm sm:col-span-3">
          合作需求 <span className="text-xs text-ink-muted">寫邀約信會用到；可以增減合作方案</span>
          <textarea value={values.needs} onChange={set("needs")} rows={4} maxLength={2000} className={input} />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={() => void save()} disabled={busy !== ""} className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
          {busy === "save" ? "儲存中…" : file ? "儲存（含新版企劃書）" : "儲存"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setFile(null);
            setValues({ name: event.name, date: event.date, deadline: event.deadline, summary: event.summary, needs: event.needs });
          }}
          className="px-3 text-sm text-ink-muted"
        >
          取消
        </button>
      </div>
    </div>
  );
}
