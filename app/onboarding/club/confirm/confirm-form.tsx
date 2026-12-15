"use client";

import { useActionState, useState } from "react";

import Shell, { MiniApp, MiniCard, MiniTable, Notice, ReadOnlyField } from "@/components/onboarding/shell";
import { Avatar, Button, Field, IconCheck, Input } from "@/components/ui";
import { CLUB_NAME_MAX_LENGTH } from "@/lib/club-name";
import { confirmClubAction } from "../../actions";

export function ConfirmForm({ name, googleEmail }: { name: string; googleEmail: string }) {
  const [clubName, setClubName] = useState(name);
  const [state, action, pending] = useActionState(confirmClubAction, undefined);
  return (
    <Shell
      step="confirm"
      title="確認社團資料"
      description="社團帳號已經連接好了。確認一下名稱，之後在設定裡也可以改。"
      preview={
        <MiniApp
          club={clubName.trim() || "社團名稱"}
          active="首頁"
          overlay={
            <MiniCard title="社團帳號">
              <div className="flex items-center gap-2">
                <Avatar name={clubName || "社"} size={24} shape="square" />
                <div className="min-w-0">
                  <p className="truncate text-caption font-medium text-text">{clubName || "社團名稱"}</p>
                  <p className="truncate text-caption text-text-muted">{googleEmail}</p>
                </div>
              </div>
              <div className="mt-2.5 space-y-1 border-t border-border pt-2.5 text-caption text-text-muted">
                <p className="flex items-center gap-1.5"><IconCheck size={12} className="text-green-fg" />可以從社團信箱寄信</p>
                <p className="flex items-center gap-1.5"><IconCheck size={12} className="text-green-fg" />可以在社團雲端硬碟建立試算表</p>
              </div>
            </MiniCard>
          }
        >
          <MiniTable columns={["待辦", "負責人", "期限"]} rows={10} />
        </MiniApp>
      }
    >
      <Notice kind="success" message="連接完成，你現在是這個社團的公關長。" />
      {state?.error && <Notice kind="error" message={state.error} />}
      <form action={action} className="space-y-4">
        <Field label="社團名稱">
          {(p) => <Input {...p} name="clubName" required maxLength={CLUB_NAME_MAX_LENGTH} value={clubName} onChange={(e) => setClubName(e.target.value)} />}
        </Field>
        <ReadOnlyField label="社團 Google 帳號" value={googleEmail} hint="要換帳號需要重新連接，目前不開放（D-029）。" />
        <Button type="submit" variant="primary" loading={pending} className="w-full">
          {pending ? "儲存中…" : "確認，下一步"}
        </Button>
      </form>
    </Shell>
  );
}
