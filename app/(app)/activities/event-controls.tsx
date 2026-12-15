"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, Callout, IconUpload, Input, Label, Select, Spinner, Textarea, buttonClass, cn } from "@/components/ui";
import { missingRequired, proposalSizeError } from "@/lib/events/form-check";

const STATUSES = ["籌備中", "招商中", "招商結束", "活動結束"] as const;
/** 標籤＋欄位（欄位放在 label 裡，維持原本的點標籤即聚焦） */
function FieldLabel({ label, hint, className, children }: { label: React.ReactNode; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1 text-table font-medium text-text", className)}>
      <span>{label}{hint && <span className="ml-1.5 text-caption font-normal text-text-muted">{hint}</span>}</span>
      {children}
    </label>
  );
}
const required = <span className="ml-0.5 text-red-fg" aria-hidden="true">*</span>;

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
      {error && <span role="alert" className="text-caption text-red-fg">{error}</span>}
      <Select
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
        className="w-28"
      >
        {STATUSES.map((s) => <option key={s}>{s}</option>)}
      </Select>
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
    ok ? null : <span className="block text-caption font-normal text-orange-fg">{text}</span>;

  return (
    <div className="space-y-4 px-4 py-4">
      {done && (
        <Callout tone="success">
          已建立「{done.name}」，企劃書存在社團雲端的「最強一人公關部」資料夾。
          <a href={done.proposalLink} target="_blank" rel="noopener noreferrer" className="ml-1 underline">查看企劃書</a>
        </Callout>
      )}
      {error && <Callout tone="error">{error}</Callout>}

      <div>
        <label className={buttonClass(file ? "secondary" : "primary", "md", "cursor-pointer has-disabled:pointer-events-none has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rose")}>
          {busy === "read" ? <Spinner /> : <IconUpload />}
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
        {!file && <p className="mt-2 text-caption text-text-muted">PDF，最大 4 MB。AI 會讀企劃書，整理好活動資料，你只要確認。</p>}
      </div>

      {found && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldLabel className="sm:col-span-2" label={<>活動名稱{required}</>}>
              <Input value={values.name} onChange={set("name")} maxLength={60} />
              {missing(found.name || values.name !== "", "企劃書裡沒找到活動名稱，請填上")}
            </FieldLabel>
            <FieldLabel label={<>活動日期{required}</>}>
              <Input type="date" value={values.date} onChange={set("date")} />
              {missing(found.date || values.date !== "", "企劃書裡沒找到活動日期，請填上")}
            </FieldLabel>
            <FieldLabel label="招商截止日">
              <Input type="date" value={values.deadline} onChange={set("deadline")} />
              {missing(found.deadline || values.deadline !== "", "企劃書裡沒寫招商截止日，有的話請補上（過了就不再建議催信）")}
            </FieldLabel>
            <FieldLabel label="活動狀態">
              <Select value={values.status} onChange={set("status")}>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </Select>
            </FieldLabel>
          </div>
          {(values.summary || values.needs) && (
            <details className="rounded-card border border-border bg-surface px-3 py-2.5 text-table text-text">
              <summary className="cursor-pointer text-text-muted">AI 從企劃書整理的活動簡介與合作需求（會寫進社團資料庫）</summary>
              {values.summary && <p className="mt-3 whitespace-pre-wrap"><span className="text-text-muted">活動簡介：</span>{values.summary}</p>}
              {values.needs && <p className="mt-2 whitespace-pre-wrap"><span className="text-text-muted">合作需求：</span>{values.needs}</p>}
            </details>
          )}
          <Button variant="primary" onClick={() => void create()} disabled={busy !== "" || missingRequired(values).length > 0} loading={busy === "create"}>
            {busy === "create" ? "建立中…" : "建立活動"}
          </Button>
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
      <Button size="sm" onClick={() => setOpen(true)}>
        編輯
      </Button>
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
    <div className="mt-1 w-full space-y-3 rounded-card border border-border bg-canvas px-4 py-4">
      {error && <Callout tone="error">{error}</Callout>}
      <div className="grid gap-3 sm:grid-cols-3">
        <FieldLabel className="sm:col-span-3" label="活動名稱">
          <Input value={values.name} onChange={set("name")} maxLength={60} />
        </FieldLabel>
        <FieldLabel label="活動日期">
          <Input type="date" value={values.date} onChange={set("date")} />
        </FieldLabel>
        <FieldLabel label="招商截止日">
          <Input type="date" value={values.deadline} onChange={set("deadline")} />
        </FieldLabel>
        <div className="flex flex-col gap-1">
          <Label>企劃書（目前 {event.proposalVersion || "無"}）</Label>
          <label className={buttonClass("secondary", "md", "w-full cursor-pointer has-disabled:pointer-events-none has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rose")}>
            {busy === "read" ? <Spinner /> : <IconUpload />}
            <span className="truncate">{busy === "read" ? "AI 正在讀新版…" : file ? `新版：${file.name}` : "上傳新版企劃書"}</span>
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
        <FieldLabel className="sm:col-span-3" label="活動簡介">
          <Textarea value={values.summary} onChange={set("summary")} rows={3} maxLength={2000} />
        </FieldLabel>
        <FieldLabel className="sm:col-span-3" label="合作需求" hint="寫邀約信會用到；可以增減合作方案">
          <Textarea value={values.needs} onChange={set("needs")} rows={4} maxLength={2000} />
        </FieldLabel>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => void save()} disabled={busy !== ""} loading={busy === "save"}>
          {busy === "save" ? "儲存中…" : file ? "儲存（含新版企劃書）" : "儲存"}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setOpen(false);
            setFile(null);
            setValues({ name: event.name, date: event.date, deadline: event.deadline, summary: event.summary, needs: event.needs });
          }}
        >
          取消
        </Button>
      </div>
    </div>
  );
}
