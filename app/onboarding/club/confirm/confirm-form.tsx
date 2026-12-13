"use client";

import { useActionState, useState } from "react";

import Shell, { Avatar, Notice, ui } from "@/components/onboarding/shell";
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
        <div className={ui.card}>
          <div className="flex items-center gap-3">
            <Avatar name={clubName || "社"} size={36} />
            <div>
              <p className="text-ink">{clubName || "社團名稱"}</p>
              <p className="text-xs text-ink-muted">{googleEmail}</p>
            </div>
          </div>
          <div className="mt-4 space-y-2 border-t border-line pt-4 text-xs text-ink-muted">
            <p>✓ 可以從社團信箱寄信</p>
            <p>✓ 可以在社團雲端硬碟建立試算表</p>
          </div>
        </div>
      }
    >
      <Notice kind="success" message="連接完成，你現在是這個社團的公關長。" />
      {state?.error && <Notice kind="error" message={state.error} />}
      <form action={action} className="space-y-5">
        <label className={ui.label}>
          社團名稱
          <input name="clubName" required maxLength={CLUB_NAME_MAX_LENGTH} value={clubName} onChange={(e) => setClubName(e.target.value)} className={ui.input} />
        </label>
        <div>
          <p className={ui.label}>社團 Google 帳號</p>
          <p className="mt-1 rounded-lg border border-line bg-cream px-3 py-2.5 text-ink-muted">{googleEmail}</p>
          <p className="mt-1 text-xs text-ink-muted">要換帳號需要重新連接，目前先不開放（D-029）。</p>
        </div>
        <button type="submit" disabled={pending} className={ui.primary}>
          {pending ? "儲存中…" : "確認，下一步"}
        </button>
      </form>
    </Shell>
  );
}
