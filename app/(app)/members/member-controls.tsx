"use client";

import { useActionState, useState, useTransition } from "react";

import { Button, Callout, IconPlus, Input } from "@/components/ui";
import { Switch } from "@/components/ui/client";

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
      className="space-y-2"
    >
      {state?.error && <Callout tone="error">{state.error}</Callout>}
      {state?.info && <Callout tone="success">{state.info}</Callout>}
      {emails.map((value, i) => (
        <Input
          key={i}
          name="email"
          type="email"
          value={value}
          onChange={(e) => setEmails(emails.map((v, j) => (j === i ? e.target.value : v)))}
          placeholder="member@gmail.com"
          aria-label={`組員 Email ${i + 1}`}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button variant="ghost" size="sm" icon={<IconPlus size={14} />} onClick={() => setEmails([...emails, ""])}>
          再加一位
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={pending} className="ml-auto">
          {pending ? "加入中…" : "加入名單"}
        </Button>
      </div>
    </form>
  );
}

export function RemoveButton({ email }: { email: string }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
        移除
      </Button>
    );
  }
  return (
    <form action={removeMemberAction} className="flex items-center justify-end gap-1.5">
      <input type="hidden" name="email" value={email} />
      <span className="text-caption text-red-fg">確定移除？</span>
      <Button type="submit" variant="danger" size="sm">移除</Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>取消</Button>
    </form>
  );
}

/** D-034：開放組員自己審核並寄信，預設關；打開時要再確認一次，關閉直接送出 */
export function SendSwitch({ on }: { on: boolean }) {
  const [asking, setAsking] = useState(false);
  const [saving, startSaving] = useTransition();
  return (
    <div>
      <Switch
        checked={on || asking}
        disabled={saving}
        label="開放組員自己審核並寄信"
        description={on ? "目前開放：組員核准自己的信後就能寄出，每封仍要逐封確認。" : "目前關閉：組員的信要送給公關長審核。"}
        onChange={(next) => {
          if (next) {
            setAsking(true);
            return;
          }
          if (!on) {
            setAsking(false);
            return;
          }
          startSaving(() => setMembersCanSendAction(new FormData()));
        }}
      />
      {asking && !on && (
        <form action={setMembersCanSendAction} className="mt-3">
          <input type="hidden" name="value" value="on" />
          <Callout
            tone="warning"
            title="開放後，組員寄出的信不會再經過你審核"
            action={
              <div className="flex gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>取消</Button>
                <Button type="submit" variant="primary" size="sm">確定開放</Button>
              </div>
            }
          >
            只靠寄前檢核和組員自己逐封確認。確定要開放嗎？
          </Callout>
        </form>
      )}
    </div>
  );
}
