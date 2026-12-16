"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button, Callout, IconUpload, Input, Label, Select, Spinner, Textarea, buttonClass, cn } from "@/components/ui";
import { EventForm, NEW_EVENT_STATUS_OPTIONS as STATUSES, type CreatedEvent } from "@/components/events/event-form";
import { useRefreshAndWait } from "@/components/ui/use-refresh";
import { proposalSizeError } from "@/lib/events/form-check";

/** 標籤＋欄位（欄位放在 label 裡，維持原本的點標籤即聚焦） */
function FieldLabel({ label, hint, className, children }: { label: React.ReactNode; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1 text-table font-medium text-text", className)}>
      <span>{label}{hint && <span className="ml-1.5 text-caption font-normal text-text-muted">{hint}</span>}</span>
      {children}
    </label>
  );
}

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
  const [, startTransition] = useTransition();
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
            startTransition(() => router.refresh());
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

/**
 * 建立活動（12/11 Liana 定）：一開始只有「上傳企劃書」。AI 讀完才出現欄位，企劃書裡找得到的先填好、找不到的標出來請人補。
 * 12/16 F4：表單和首頁 Agent 卡片共用 EventForm；活動簡介、合作需求可以修改，以使用者送出的為準。
 */
export function CreateEventForm() {
  const refreshAndWait = useRefreshAndWait();
  const [done, setDone] = useState<CreatedEvent | null>(null);

  return (
    <div className="space-y-4 px-4 py-4">
      {done && (
        <Callout tone="success">
          已建立「{done.name}」，企劃書存在社團雲端的「最強一人公關部」資料夾。
          <a href={done.proposalLink} target="_blank" rel="noopener noreferrer" className="ml-1 underline">查看企劃書</a>
        </Callout>
      )}
      <EventForm
        onCreated={async (event) => {
          // 12/16 G3：先等活動列表重新讀好，成功訊息再跟新活動一起出現（這段時間按鈕維持「建立中…」）
          await refreshAndWait();
          setDone(event);
        }}
      />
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
  const [, startTransition] = useTransition();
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
      startTransition(() => router.refresh());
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
        <FieldLabel className="sm:col-span-3" label="活動簡介" hint="AI 從企劃書整理，可以修改">
          <Textarea value={values.summary} onChange={set("summary")} rows={3} maxLength={2000} />
        </FieldLabel>
        <FieldLabel className="sm:col-span-3" label="合作需求" hint="AI 從企劃書整理，可以修改；寫邀約信會用到">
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
