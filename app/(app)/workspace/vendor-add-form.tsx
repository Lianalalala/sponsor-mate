"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button, Callout, Field, IconPlus, Input } from "@/components/ui";
import { Dialog } from "@/components/ui/client";

// 「廠商」頁的手動新增（12/12）。跟首頁 Agent 的確認卡共用 /api/vendors：先預覽檢查，確認後才寫進廠商名單。
// 按鈕放在頁首右側，按下後在對話框裡填寫。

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
  const formId = useId();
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

  const close = () => { setOpen(false); setPreview(null); setMessage(null); };

  const field = (key: keyof typeof EMPTY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label}>
      {(p) => <Input {...p} value={form[key]} onChange={set(key)} {...props} />}
    </Field>
  );

  return (
    <>
      <div className="flex items-center gap-3">
        {!open && message && <p role="status" className="text-caption text-green-fg">{message.text}</p>}
        <Button variant="primary" size="sm" icon={<IconPlus />} onClick={() => setOpen(true)}>新增廠商</Button>
      </div>
      <Dialog
        open={open}
        onClose={close}
        title="新增廠商"
        description="會先檢查有沒有跟廠商名單裡既有的廠商重複，確認後才寫進社團資料庫。"
        className="w-[min(92vw,560px)]"
        footer={<>
          <Button variant="ghost" onClick={close}>取消</Button>
          <Button type="submit" form={formId} variant="primary" disabled={busy || !form.name.trim()} loading={busy}>
            {busy ? "處理中…" : preview ? `確認新增（${preview.id}）` : "檢查"}
          </Button>
        </>}
      >
        <form id={formId} onSubmit={(e) => { e.preventDefault(); void run(preview ? "add" : "preview"); }} className="grid gap-3 sm:grid-cols-2">
          {field("name", "廠商名稱（必填）", { required: true, maxLength: 100 })}
          {field("email", "Email", { type: "email", maxLength: 254 })}
          {field("phone", "電話", { maxLength: 50 })}
          {field("contactPerson", "聯絡窗口", { maxLength: 50 })}
          {field("industry", "產業類別", { maxLength: 50 })}
          {field("note", "備註", { maxLength: 300 })}
        </form>
        <div className="mt-3 space-y-2 empty:hidden">
          {preview && preview.similar.length > 0 && (
            <Callout tone="warning">
              廠商名單裡有名稱相似的廠商：{preview.similar.map((s) => `${s.name}（${s.id}）`).join("、")}。確定不是同一家再按確認新增。
            </Callout>
          )}
          {preview && preview.similar.length === 0 && <Callout tone="success">沒有重複，可以新增，ID 會是 {preview.id}。</Callout>}
          {message && <Callout tone={message.tone === "error" ? "error" : "success"}>{message.text}</Callout>}
        </div>
      </Dialog>
    </>
  );
}
