"use client";

// 建立活動表單（12/16 F4）：活動頁和首頁 Agent 的建立活動卡片共用同一個元件，欄位與行為一致。
// 流程：上傳企劃書 → /api/events/read-proposal 讓 AI 讀（不寫入）→ 欄位出現，企劃書有寫的先填好 →
// 使用者確認、可以修改活動簡介與合作需求 → 按「建立活動」才呼叫 /api/events 寫入。
// 簡介、合作需求以使用者送出的為準：使用者動過這兩欄就送 briefEdited=true，伺服器不會再用 AI 蓋掉（lib/events/create-http.ts）。

import { useRef, useState, type ReactNode } from "react";

import { Button, buttonClass, Callout, cn, IconUpload, Input, Select, Spinner, Textarea } from "@/components/ui";
import { missingRequired, needsDeadlineHint, proposalSizeError, REQUIRED_LABELS } from "@/lib/events/form-check";

export const NEW_EVENT_STATUS_OPTIONS = ["籌備中", "招商中", "招商結束", "活動結束"] as const;
const EMPTY = { name: "", date: "", deadline: "", status: "籌備中", summary: "", needs: "" };
type Values = typeof EMPTY;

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

const BRIEF_HINT = "AI 從企劃書整理，可以修改";

export function EventForm({
  size = "md",
  onCreated,
  extraActions,
  className,
  actionsClassName,
  demo,
}: {
  /** md：活動頁；sm：首頁 Agent 卡片 */
  size?: "sm" | "md";
  /**
   * 建立成功後呼叫。可以回傳 Promise（例如等活動列表重新讀好）：等它完成才把表單清空、按鈕才結束「建立中…」，
   * 成功訊息和列表裡的新活動會同時出現（12/16 G3）。
   */
  onCreated: (event: CreatedEvent) => unknown;
  /** 放在「建立活動」旁邊的按鈕（例如卡片的「取消」）；上傳前就會出現 */
  extraActions?: (busy: boolean) => ReactNode;
  className?: string;
  actionsClassName?: string;
  /** 只給 /dev/preview：直接顯示「AI 讀完企劃書」之後的欄位，按「建立活動」不送出 */
  demo?: { values: Partial<Values>; onSubmit: () => void };
}) {
  const [file, setFile] = useState<File | null>(() => (demo ? new File([], "示範企劃書.pdf") : null));
  const [values, setValues] = useState<Values>(() => ({ ...EMPTY, ...demo?.values }));
  /** 企劃書裡有寫的欄位；null 代表還沒讀企劃書（欄位不出現） */
  const [found, setFound] = useState<{ name: boolean; date: boolean; deadline: boolean } | null>(
    () => (demo ? { name: Boolean(demo.values.name), date: Boolean(demo.values.date), deadline: Boolean(demo.values.deadline) } : null),
  );
  /** 使用者動過活動簡介或合作需求（包含清空）；建立時告訴伺服器不要再用 AI 補 */
  const [briefEdited, setBriefEdited] = useState(false);
  const [busy, setBusy] = useState<"" | "read" | "create">("");
  const [error, setError] = useState("");
  /** 按下就鎖住，避免連點送出兩次（state 更新前的第二下也擋得住） */
  const lock = useRef(false);

  const set = (key: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    if (key === "summary" || key === "needs") setBriefEdited(true);
    setValues((v) => ({ ...v, [key]: value }));
  };

  async function read(next: File) {
    const tooLarge = proposalSizeError(next.size);
    if (tooLarge) return setError(tooLarge);
    if (lock.current) return;
    lock.current = true;
    setFile(next);
    setError("");
    setBusy("read");
    try {
      const form = new FormData();
      form.set("proposal", next);
      const facts = await postForm("/api/events/read-proposal", form);
      setValues({ ...EMPTY, name: facts.name ?? "", date: facts.date ?? "", deadline: facts.deadline ?? "", summary: facts.summary ?? "", needs: facts.needs ?? "" });
      setFound({ name: Boolean(facts.name), date: Boolean(facts.date), deadline: Boolean(facts.deadline) });
    } catch (err) {
      // AI 讀不了也可以繼續：欄位全部打開讓人填；簡介和合作需求沒填的話，建立時伺服器會再試著讀一次
      setValues(EMPTY);
      setFound({ name: false, date: false, deadline: false });
      setError((err as Error).message);
    } finally {
      setBriefEdited(false);
      setBusy("");
      lock.current = false;
    }
  }

  const missing = missingRequired(values);

  async function create() {
    if (demo) return demo.onSubmit();
    if (lock.current || !file || missing.length > 0) return;
    lock.current = true;
    setBusy("create");
    setError("");
    try {
      const form = new FormData();
      form.set("proposal", file);
      for (const [k, v] of Object.entries(values)) form.set(k, v);
      form.set("briefEdited", briefEdited ? "true" : "false");
      const data = await postForm("/api/events", form);
      // 已經寫入：外層更新畫面失敗也不能顯示成「建立失敗」（使用者會再按一次、建出兩筆）
      await Promise.resolve(onCreated(data.event)).catch(() => undefined);
      setFile(null);
      setFound(null);
      setValues(EMPTY);
      setBriefEdited(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
      lock.current = false;
    }
  }

  const sm = size === "sm";
  const field = "mt-1 font-normal";
  const label = "block text-table font-medium text-text";
  const required = <span className="text-red-fg" aria-hidden="true">*</span>;
  const note = (text: string) => <span className="ml-1.5 text-caption font-normal text-text-muted">{text}</span>;
  const hint = (show: boolean, text: string, isRequired: boolean) =>
    show ? <span className={cn("mt-1 block text-caption font-normal", isRequired ? "text-red-fg" : "text-orange-fg")}>{text}</span> : null;
  const actions = extraActions?.(busy !== "");

  return (
    <div className={cn("space-y-3 text-table", className)}>
      <div>
        <label className={buttonClass(file ? "secondary" : "primary", sm ? "sm" : "md", cn("cursor-pointer has-disabled:pointer-events-none has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rose"))}>
          {busy === "read" ? <Spinner /> : <IconUpload size={sm ? 12 : undefined} />}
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

      {found && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={cn(label, "sm:col-span-2")}>
            活動名稱 {required}
            <Input value={values.name} onChange={set("name")} maxLength={60} className={field} />
            {hint(!values.name.trim(), found.name ? "請填活動名稱" : "企劃書裡沒找到活動名稱，請填上", true)}
          </label>
          <label className={label}>
            活動日期 {required}
            <Input type="date" value={values.date} onChange={set("date")} className={field} />
            {hint(!values.date.trim(), found.date ? "請填活動日期" : "企劃書裡沒找到活動日期，請填上", true)}
          </label>
          <label className={label}>
            招商截止日
            <Input type="date" value={values.deadline} onChange={set("deadline")} className={field} />
            {hint(needsDeadlineHint(values), "企劃書裡沒寫招商截止日，有的話請補上（過了就不再建議催信）", false)}
          </label>
          <label className={label}>
            活動狀態
            <Select value={values.status} onChange={set("status")} className={field}>
              {NEW_EVENT_STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}
            </Select>
          </label>
          <label className={cn(label, "sm:col-span-2")}>
            活動簡介{note(BRIEF_HINT)}
            <Textarea value={values.summary} onChange={set("summary")} rows={3} maxLength={2000} className={field} placeholder="企劃書裡沒找到的話，可以自己填" />
          </label>
          <label className={cn(label, "sm:col-span-2")}>
            合作需求{note(BRIEF_HINT)}
            <Textarea value={values.needs} onChange={set("needs")} rows={4} maxLength={2000} className={field} placeholder="例如現金贊助、物資贊助、攤位、曝光方式與回饋（寫邀約信會用到）" />
          </label>
        </div>
      )}

      {error && <Callout tone="error">{error}</Callout>}

      {(found || actions) && (
        <div className={cn("flex flex-wrap items-center gap-2", actionsClassName)}>
          {found && (
            <Button variant="primary" size={sm ? "sm" : "md"} disabled={busy !== "" || missing.length > 0} loading={busy === "create"} onClick={() => void create()}>
              {busy === "create" ? "建立中…" : "建立活動"}
            </Button>
          )}
          {actions}
          {found && missing.length > 0 && <span className="text-caption text-red-fg">還要補：{missing.map((m) => REQUIRED_LABELS[m]).join("、")}</span>}
        </div>
      )}
    </div>
  );
}
