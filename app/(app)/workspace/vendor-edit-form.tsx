"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button, Callout, Field, IconEdit, Input } from "@/components/ui";
import { Checkbox, Dialog } from "@/components/ui/client";

// 「廠商」頁點進一家廠商後的修改表單（12/12）。跟首頁 Agent 的修改確認卡共用 /api/vendors：
// 先檢查（列出改前→改後），確認後才寫進廠商名單。按鈕放在頁首右側，按下後在對話框裡修改。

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
  const formId = useId();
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

  const close = () => { setOpen(false); setForm(initial); setChanges(null); setMessage(null); };

  const input = (key: "name" | "email" | "phone" | "contactPerson" | "note", label: string) => (
    <Field label={label}>
      {(p) => <Input {...p} value={form[key]} onChange={(e) => { setForm({ ...form, [key]: e.target.value }); setChanges(null); }} />}
    </Field>
  );

  return (
    <>
      <div className="flex items-center gap-3">
        {!open && message && <p role="status" className="text-caption text-green-fg">{message.text}</p>}
        <Button size="sm" icon={<IconEdit />} onClick={() => setOpen(true)}>修改這家廠商</Button>
      </div>
      <Dialog
        open={open}
        onClose={close}
        title={`修改 ${initial.id}`}
        className="w-[min(92vw,560px)]"
        footer={<>
          <Button variant="ghost" onClick={close}>取消</Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {busy ? "處理中…" : changes ? "確認修改" : "檢查"}
          </Button>
        </>}
      >
        <form id={formId} onSubmit={(e) => { e.preventDefault(); void run(changes ? "update" : "preview_update"); }} className="grid gap-3 sm:grid-cols-2">
          {input("name", "廠商名稱")}
          {input("email", "Email")}
          {input("phone", "電話")}
          {input("contactPerson", "聯絡窗口")}
          {input("note", "備註")}
          <Checkbox
            className="sm:pt-6"
            label="廠商主動要求停止聯絡"
            checked={form.stopContact}
            onChange={(e) => { setForm({ ...form, stopContact: e.target.checked }); setChanges(null); }}
          />
        </form>
        <div className="mt-3 space-y-2 empty:hidden">
          {changes && (
            <ul className="space-y-1 rounded-card border border-border bg-surface px-3 py-2 text-table">
              {changes.map((c) => <li key={c.column}><span className="text-text-muted">{c.column}：</span><span className="text-text-faint line-through">{c.before || "（空白）"}</span> → <span className="font-medium text-text">{c.after || "（空白）"}</span></li>)}
            </ul>
          )}
          {message && <Callout tone={message.tone === "error" ? "error" : "success"}>{message.text}</Callout>}
        </div>
      </Dialog>
    </>
  );
}
