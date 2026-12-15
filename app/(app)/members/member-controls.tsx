"use client";

import { useActionState, useState, useTransition } from "react";

import { Badge, Button, Callout, IconPlus, Input } from "@/components/ui";
import { ConfirmDialog, SubmitButton, Switch, useToast } from "@/components/ui/client";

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
      <SubmitButton variant="danger" size="sm" pendingLabel="移除中…">移除</SubmitButton>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>取消</Button>
    </form>
  );
}

const SEND_COPY = {
  on: "開：組員寫好信可以直接寄出（每封仍要組員逐封確認，並通過寄前檢核）。",
  off: "關：組員寫好信要送公關長審核，核准後才寄出。",
};

/**
 * D-034「組員可自行寄信」開關（M11）：左邊名稱＋一句說明，右邊 Switch。
 * 切換時先跳確認（開、關都要確認），成功後 Toast；畫面在伺服器回覆前就先顯示新狀態，失敗會換回來。
 */
export function SendSwitch({ on }: { on: boolean }) {
  const [pendingValue, setPendingValue] = useState<boolean | null>(null);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const [saving, startSaving] = useTransition();
  const { toast } = useToast();
  const checked = optimistic ?? on;

  function confirm() {
    const next = pendingValue;
    if (next === null) return;
    startSaving(async () => {
      setOptimistic(next);
      const result = await setMembersCanSendAction(next);
      setPendingValue(null);
      if (result.ok) {
        toast({ title: next ? "已開放組員自行寄信" : "已改回由公關長審核", description: next ? SEND_COPY.on : SEND_COPY.off });
      } else {
        setOptimistic(null);
        toast({ tone: "error", title: "設定沒有儲存", description: "請重新整理頁面後再試一次。" });
      }
    });
  }

  return (
    <div>
      <Switch
        checked={checked}
        disabled={saving}
        label="組員可自行寄信"
        description={checked ? SEND_COPY.on : SEND_COPY.off}
        onChange={(next) => setPendingValue(next)}
      />
      <ConfirmDialog
        open={pendingValue !== null}
        onClose={() => { if (!saving) setPendingValue(null); }}
        onConfirm={confirm}
        busy={saving}
        title={pendingValue ? "開放組員自行寄信？" : "改回由公關長審核？"}
        description={
          pendingValue
            ? "開放後，組員寄出的信不會再經過你審核，只靠寄前檢核和組員自己逐封確認。"
            : "關閉後，組員寫好的信要送給你審核，你核准後才會寄出。"
        }
        confirmLabel={pendingValue ? "確定開放" : "確定關閉"}
      />
    </div>
  );
}

/** 「組員可以新增廠商」：未來功能（見 docs/ROADMAP.md），目前只顯示停用的開關＋「即將推出」，不能操作。 */
export function AddVendorSwitchComingSoon() {
  return (
    <div aria-disabled="true" className="mt-4 border-t border-border pt-4">
      <Switch
        checked={false}
        disabled
        onChange={() => {}}
        label={
          <span className="inline-flex items-center gap-2">
            組員可以新增廠商
            <Badge tone="gray">即將推出</Badge>
          </span>
        }
        description="之後開放組員自己把新廠商加進廠商名單。"
      />
    </div>
  );
}
