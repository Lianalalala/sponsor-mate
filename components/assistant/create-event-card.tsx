"use client";

// 首頁 Agent 對話裡的「建立活動」卡片（12/13）。
// 重用活動頁同一套 API：先 /api/events/read-proposal 讓 AI 讀企劃書（不寫入），
// 公關長確認、補完必填後按「建立活動」才呼叫 /api/events 寫進活動紀錄（企劃書存社團雲端）。
// Agent 只能讓這張卡片出現，寫入一律由這裡的按鈕觸發（D-037、D-038）。

import { useState } from "react";

import { Badge, Button, buttonClass, Callout, Card, cn, IconUpload, Input, Select, Textarea } from "@/components/ui";
import { missingRequired, needsDeadlineHint, proposalSizeError, REQUIRED_LABELS } from "@/lib/events/form-check";

const STATUSES = ["籌備中", "招商中", "招商結束", "活動結束"] as const;
const EMPTY = { name: "", date: "", deadline: "", status: "籌備中", summary: "", needs: "" };
const field = "mt-1 font-normal";

export interface CreatedEvent {
  id: string;
  name: string;
  proposalLink: string;
}

async function postForm(url: string, form: FormData) {
  const res = await fetch(url, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (res.status === 413) throw new Error("企劃書檔案太大，請先壓縮 PDF 再上傳。");
  if (!res.ok) throw new Error(data.error ?? "處理時發生錯誤，請再試一次");
  return data;
}

export default function CreateEventCard({ onCreated }: { onCreated: (event: CreatedEvent) => void }) {
  const [state, setState] = useState<"upload" | "preview" | "created" | "cancelled">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState(EMPTY);
  /** 企劃書裡有寫的欄位（沒寫的要標出來請人補） */
  const [found, setFound] = useState({ name: false, date: false, deadline: false });
  const [busy, setBusy] = useState<"" | "read" | "create">("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedEvent | null>(null);
  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setValues({ ...values, [key]: e.target.value });

  async function read(next: File) {
    const tooLarge = proposalSizeError(next.size);
    if (tooLarge) return setError(tooLarge);
    setFile(next);
    setError("");
    setBusy("read");
    try {
      const form = new FormData();
      form.set("proposal", next);
      const facts = await postForm("/api/events/read-proposal", form);
      setValues({ ...EMPTY, name: facts.name ?? "", date: facts.date ?? "", deadline: facts.deadline ?? "", summary: facts.summary ?? "", needs: facts.needs ?? "" });
      setFound({ name: Boolean(facts.name), date: Boolean(facts.date), deadline: Boolean(facts.deadline) });
    } catch (e) {
      // AI 讀不了也可以繼續：欄位全部打開讓人填（建立時伺服器會再試著讀一次簡介與合作需求）
      setValues(EMPTY);
      setFound({ name: false, date: false, deadline: false });
      setError((e as Error).message);
    } finally {
      setBusy("");
      setState("preview");
    }
  }

  const missing = missingRequired(values);

  async function create() {
    if (!file || missing.length > 0) return;
    setError("");
    setBusy("create");
    try {
      const form = new FormData();
      form.set("proposal", file);
      for (const [k, v] of Object.entries(values)) form.set(k, v);
      const data = await postForm("/api/events", form);
      setCreated(data.event);
      setState("created");
      onCreated(data.event);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (state === "cancelled") {
    return <Card className="px-4 py-3 text-table text-text-muted">已取消建立活動。</Card>;
  }

  const hint = (show: boolean, text: string, required: boolean) =>
    show ? <span className={cn("mt-1 block text-caption", required ? "text-red-fg" : "text-orange-fg")}>{text}</span> : null;
  const label = "block text-table font-medium text-text";

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <span className="text-body font-medium text-text">建立活動{created ? `：${created.name}` : ""}</span>
        <span className="ml-auto">
          {state === "created"
            ? <Badge tone="green" dot>已建立 {created?.id}</Badge>
            : <Badge tone="yellow" dot>待確認</Badge>}
        </span>
      </div>

      <div className="space-y-3 px-4 py-3 text-table">
        {state === "created" && created && (
          <p className="text-text">
            已建立「{created.name}」，企劃書存在社團雲端的「最強一人公關部」資料夾。
            {created.proposalLink && <a href={created.proposalLink} target="_blank" rel="noopener noreferrer" className="ml-1 text-text underline underline-offset-4 hover:text-text-muted">查看企劃書</a>}
          </p>
        )}

        {state !== "created" && (
          <div>
            <label className={buttonClass(file ? "secondary" : "primary", "sm", cn("cursor-pointer", busy && "pointer-events-none opacity-60"))}>
              <IconUpload size={12} />
              {busy === "read" ? "AI 正在讀企劃書…" : file ? `重新上傳（目前：${file.name}）` : "上傳企劃書（PDF）"}
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                disabled={busy !== ""}
                onChange={(e) => {
                  const next = e.target.files?.[0];
                  if (next) void read(next);
                  e.target.value = "";
                }}
              />
            </label>
            {!file && <p className="mt-2 text-caption text-text-muted">PDF，最大 4 MB。AI 會讀企劃書、先填好活動資料，你確認後再建立。</p>}
          </div>
        )}

        {state === "preview" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={cn(label, "sm:col-span-2")}>
              活動名稱 <span className="text-red-fg">*</span>
              <Input value={values.name} onChange={set("name")} maxLength={60} className={field} />
              {hint(!values.name.trim(), found.name ? "請填活動名稱" : "活動名稱：企劃書沒寫，請補上", true)}
            </label>
            <label className={label}>
              活動日期 <span className="text-red-fg">*</span>
              <Input type="date" value={values.date} onChange={set("date")} className={field} />
              {hint(!values.date.trim(), found.date ? "請填活動日期" : "活動日期：企劃書沒寫，請補上", true)}
            </label>
            <label className={label}>
              招商截止日
              <Input type="date" value={values.deadline} onChange={set("deadline")} className={field} />
              {hint(needsDeadlineHint(values), "招商截止日：企劃書沒寫，有的話請補上（過了就不再建議催信）", false)}
            </label>
            <label className={label}>
              活動狀態
              <Select value={values.status} onChange={set("status")} className={field}>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </Select>
            </label>
            <label className={cn(label, "sm:col-span-2")}>
              活動簡介 <span className="text-caption font-normal text-text-muted">AI 從企劃書整理，可以修改</span>
              <Textarea value={values.summary} onChange={set("summary")} rows={3} maxLength={2000} className={field} />
            </label>
            <label className={cn(label, "sm:col-span-2")}>
              合作需求 <span className="text-caption font-normal text-text-muted">寫邀約信會用到</span>
              <Textarea value={values.needs} onChange={set("needs")} rows={4} maxLength={2000} className={field} />
            </label>
          </div>
        )}

        {error && <Callout tone="error">{error}</Callout>}
      </div>

      {state !== "created" && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-4 py-2.5">
          {state === "preview" && (
            <Button variant="primary" size="sm" disabled={busy !== "" || missing.length > 0} onClick={() => void create()}>
              {busy === "create" ? "建立中…" : "建立活動"}
            </Button>
          )}
          <Button variant="secondary" size="sm" disabled={busy !== ""} onClick={() => setState("cancelled")}>
            取消
          </Button>
          {state === "preview" && missing.length > 0 && (
            <span className="text-caption text-red-fg">還要補：{missing.map((m) => REQUIRED_LABELS[m]).join("、")}</span>
          )}
        </div>
      )}
    </Card>
  );
}
