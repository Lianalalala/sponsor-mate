"use client";

import { useActionState, useState } from "react";

import Shell, { MiniApp, Notice } from "@/components/onboarding/shell";
import { Badge, Button, IconPlus, Input, Person } from "@/components/ui";
import { SubmitButton } from "@/components/ui/native-form";
import { finishOnboardingAction, inviteAction } from "../actions";

export function InviteForm() {
  const [emails, setEmails] = useState(["", ""]);
  const [state, action, pending] = useActionState(inviteAction, undefined);
  const filled = emails.filter((e) => e.trim() !== "");
  return (
    <Shell
      step="invite"
      back="/onboarding/import"
      title="邀請組員"
      description="組員用自己的 Google 帳號登入，就能看到分配給他的廠商和待辦。組員不能直接開社團試算表，只能從系統操作（D-007）。"
      preview={<MembersPreview emails={filled} />}
    >
      {state?.error && <Notice kind="error" message={state.error} />}
      <form action={action} className="space-y-2">
        {emails.map((value, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              name="email"
              type="email"
              value={value}
              onChange={(e) => setEmails(emails.map((v, j) => (j === i ? e.target.value : v)))}
              placeholder="member@gmail.com"
              aria-label={`組員 Email ${i + 1}`}
            />
            <Badge className="shrink-0">組員</Badge>
          </div>
        ))}
        <Button variant="ghost" size="sm" icon={<IconPlus size={14} />} onClick={() => setEmails([...emails, ""])}>
          再加一位
        </Button>
        <Button type="submit" variant="primary" loading={pending} className="mt-3 w-full">
          {pending ? "加入中…" : "邀請並完成"}
        </Button>
      </form>
      <form action={finishOnboardingAction} className="mt-2">
        {/* F3：按下後立刻轉圈並停用（useFormStatus），目前頁面留著直到首頁準備好 */}
        <SubmitButton variant="ghost" size="sm" className="w-full" disabled={pending} pendingLabel="正在前往首頁…">
          稍後再邀請
        </SubmitButton>
      </form>
      <p className="mt-4 text-caption text-text-muted">系統不會寄邀請信，請自己用 LINE 通知組員到網站用這個 Email 登入。</p>
    </Shell>
  );
}

function MembersPreview({ emails }: { emails: string[] }) {
  const rows = [{ name: "王小明", lead: true }, ...(emails.length ? emails : ["組員的 Email"]).map((email) => ({ name: email, lead: false }))];
  return (
    <MiniApp active="成員" user={{ name: "王小明", sub: "公關長" }}>
      <div className="overflow-hidden rounded-control border border-border">
        <div className="flex h-7 items-center border-b border-border bg-surface px-2.5 text-caption text-text-muted">
          成員 <span className="ml-1 tabular-nums">{rows.length}</span>
        </div>
        {rows.map((m, i) => (
          <div key={i} className="flex h-8 items-center gap-2 border-b border-border px-2.5 text-caption text-text last:border-b-0">
            <Person name={m.name} size={16} className="min-w-0 flex-1" />
            <Badge tone={m.lead ? "rose" : "gray"}>{m.lead ? "公關長" : "組員"}</Badge>
          </div>
        ))}
      </div>
    </MiniApp>
  );
}
