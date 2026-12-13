"use client";

import { useActionState, useState } from "react";

import Shell, { Avatar, Notice, ui } from "@/components/onboarding/shell";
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
      preview={
        <div className={ui.card}>
          <p className="text-xs text-ink-muted">成員</p>
          <div className="mt-3 space-y-2">
            {(filled.length ? filled : ["組員的 Email"]).map((email, i) => (
              <div key={i} className="flex items-center gap-2">
                <Avatar name={email} size={24} />
                <span className="truncate text-sm text-ink">{email}</span>
                <span className="ml-auto rounded bg-rose-soft px-2 py-0.5 text-xs text-rose-strong">組員</span>
              </div>
            ))}
          </div>
        </div>
      }
    >
      {state?.error && <Notice kind="error" message={state.error} />}
      <form action={action} className="space-y-3">
        {emails.map((value, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              name="email"
              type="email"
              value={value}
              onChange={(e) => setEmails(emails.map((v, j) => (j === i ? e.target.value : v)))}
              placeholder="member@gmail.com"
              aria-label={`組員 Email ${i + 1}`}
              className={ui.input + " mt-0"}
            />
            <span className="shrink-0 text-sm text-ink-muted">組員</span>
          </div>
        ))}
        <button type="button" onClick={() => setEmails([...emails, ""])} className="rounded-lg border border-dashed border-line-strong px-3 py-1.5 text-sm text-ink-muted hover:text-ink">
          ＋ 再加一位
        </button>
        <button type="submit" disabled={pending} className={ui.primary + " mt-4"}>
          {pending ? "加入中…" : "邀請並完成"}
        </button>
      </form>
      <form action={finishOnboardingAction}>
        <button type="submit" className={ui.quiet + " mt-2"}>
          稍後再邀請
        </button>
      </form>
      <p className="mt-4 text-xs leading-relaxed text-ink-muted">系統不會寄邀請信，請自己用 LINE 通知組員到網站用這個 Email 登入。</p>
    </Shell>
  );
}
