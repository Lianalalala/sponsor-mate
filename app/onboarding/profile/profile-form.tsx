"use client";

import { useActionState, useState } from "react";

import Shell, { Avatar, Notice, ui } from "@/components/onboarding/shell";
import { PROFILE_TEXT_MAX } from "@/lib/onboarding/profile";
import { saveProfileAction } from "../actions";

type Values = { displayName: string; title: string; cohort: string };

export function ProfileForm({
  email,
  initial,
}: {
  email: string;
  initial: Values;
}) {
  const [values, setValues] = useState(initial);
  const [state, action, pending] = useActionState(saveProfileAction, undefined);
  const set = (key: keyof Values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues({ ...values, [key]: e.target.value });

  return (
    <Shell
      step="profile"
      title="先認識一下你"
      description="組員和廠商紀錄上會顯示你的名字和職稱。"
      preview={<ProfilePreview values={values} />}
    >
      {state?.error && <Notice kind="error" message={state.error} />}
      <form action={action} className="space-y-5">
        <div className="flex items-center gap-4">
          <Avatar name={values.displayName || email} />
          <p className="text-sm text-ink-muted">大頭貼先用名字的第一個字</p>
        </div>
        <label className={ui.label}>
          名字 <span className="text-rose-strong">*</span>
          <input name="displayName" required maxLength={PROFILE_TEXT_MAX} value={values.displayName} onChange={set("displayName")} className={ui.input} />
        </label>
        <label className={ui.label}>
          職稱
          <input name="title" maxLength={PROFILE_TEXT_MAX} value={values.title} onChange={set("title")} placeholder="公關長、公關組員" className={ui.input} />
        </label>
        <label className={ui.label}>
          屆數
          <input name="cohort" maxLength={PROFILE_TEXT_MAX} value={values.cohort} onChange={set("cohort")} placeholder="第 32 屆" className={ui.input} />
        </label>
        <div>
          <p className={ui.label}>Email</p>
          <p className="mt-1 rounded-lg border border-line bg-cream px-3 py-2.5 text-ink-muted">{email}</p>
        </div>
        <button type="submit" disabled={pending} className={ui.primary}>
          {pending ? "儲存中…" : "繼續"}
        </button>
      </form>
    </Shell>
  );
}

function ProfilePreview({ values }: { values: Values }) {
  return (
    <div className={ui.card}>
      <div className="flex items-center gap-3">
        <Avatar name={values.displayName || "?"} size={32} />
        <div>
          <p className="text-sm text-ink">{values.displayName || "你的名字"}</p>
          <p className="text-xs text-ink-muted">{[values.title, values.cohort].filter(Boolean).join("・") || "職稱・屆數"}</p>
        </div>
      </div>
      <div className={`${ui.bar} mt-4 w-4/5`} />
      <div className={`${ui.bar} mt-2 w-3/5`} />
      <div className={`${ui.bar} mt-2 w-2/3`} />
      <div className="mt-4 flex gap-2">
        <div className="h-6 flex-1 rounded-md bg-rose-soft" />
        <div className="h-6 flex-1 rounded-md bg-[#F3E4D3]" />
      </div>
    </div>
  );
}
