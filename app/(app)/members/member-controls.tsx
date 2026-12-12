"use client";

import { useActionState, useState } from "react";

import { inviteFromMembersAction, removeMemberAction, setMembersCanSendAction } from "./actions";

export function InviteBox() {
  const [emails, setEmails] = useState([""]);
  const [state, action, pending] = useActionState(inviteFromMembersAction, undefined);
  return (
    <form
      action={async (form) => {
        await action(form);
        setEmails([""]);
      }}
      className="mt-3 space-y-2 rounded-xl border border-line bg-white px-4 py-4"
    >
      {state?.error && <p role="alert" className="text-sm text-[#B4361F]">{state.error}</p>}
      {state?.info && <p role="status" className="text-sm text-[#1E6B3A]">{state.info}</p>}
      {emails.map((value, i) => (
        <input
          key={i}
          name="email"
          type="email"
          value={value}
          onChange={(e) => setEmails(emails.map((v, j) => (j === i ? e.target.value : v)))}
          placeholder="member@gmail.com"
          aria-label={`組員 Email ${i + 1}`}
          className="block w-full rounded-lg border border-line-strong bg-field px-3 py-2 placeholder:text-ink-faint focus:border-rose focus:outline-none"
        />
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" onClick={() => setEmails([...emails, ""])} className="rounded-lg border border-dashed border-line-strong px-3 py-1.5 text-sm text-ink-muted hover:text-ink">
          ＋ 再加一位
        </button>
        <button type="submit" disabled={pending} className="ml-auto rounded-lg bg-rose-strong px-4 py-1.5 text-sm font-medium text-white hover:bg-rose-hover disabled:opacity-60">
          {pending ? "加入中…" : "加入名單"}
        </button>
      </div>
    </form>
  );
}

export function RemoveButton({ email }: { email: string }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="text-xs text-ink-muted hover:text-[#B4361F]">
        移除
      </button>
    );
  }
  return (
    <form action={removeMemberAction} className="flex items-center gap-2 text-xs">
      <input type="hidden" name="email" value={email} />
      <span className="text-[#B4361F]">確定移除？</span>
      <button type="submit" className="rounded bg-[#B4361F] px-2 py-0.5 text-white">移除</button>
      <button type="button" onClick={() => setConfirming(false)} className="text-ink-muted">取消</button>
    </form>
  );
}

/** D-034：開放組員自己審核並寄信，預設關；打開時要再確認一次 */
export function SendSwitch({ on }: { on: boolean }) {
  const [asking, setAsking] = useState(false);
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p>開放組員自己審核並寄信</p>
          <p className="text-sm text-ink-muted">{on ? "目前開放：組員核准自己的信後就能寄出，每封仍要逐封確認。" : "目前關閉：組員的信要送給公關長審核。"}</p>
        </div>
        {on ? (
          <form action={setMembersCanSendAction}>
            <button type="submit" className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream">關閉</button>
          </form>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm hover:bg-cream">開放</button>
        )}
      </div>
      {asking && !on && (
        <form action={setMembersCanSendAction} className="mt-3 rounded-lg bg-rose-soft px-3 py-3 text-sm">
          <input type="hidden" name="value" value="on" />
          <p>開放後，組員寄出的信不會再經過你審核，只靠寄前檢核和組員自己逐封確認。確定要開放嗎？</p>
          <div className="mt-2 flex gap-2">
            <button type="submit" className="rounded bg-rose-strong px-3 py-1 text-white">確定開放</button>
            <button type="button" onClick={() => setAsking(false)} className="px-2 text-ink-muted">取消</button>
          </div>
        </form>
      )}
    </div>
  );
}
