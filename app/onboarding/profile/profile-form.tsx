"use client";

import { useActionState, useState } from "react";

import Shell, { MiniApp, MiniTable, Notice, ReadOnlyField } from "@/components/onboarding/shell";
import { Avatar, Button, Field, Input, Person } from "@/components/ui";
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
      <form action={action} className="space-y-4">
        <div className="flex items-center gap-3">
          <Avatar name={values.displayName || email} size={40} />
          <p className="text-table text-text-muted">大頭貼先用名字的第一個字</p>
        </div>
        <Field label="名字" required>
          {(p) => <Input {...p} name="displayName" required maxLength={PROFILE_TEXT_MAX} value={values.displayName} onChange={set("displayName")} />}
        </Field>
        <Field label="職稱">
          {(p) => <Input {...p} name="title" maxLength={PROFILE_TEXT_MAX} value={values.title} onChange={set("title")} placeholder="公關長、公關組員" />}
        </Field>
        <Field label="屆數">
          {(p) => <Input {...p} name="cohort" maxLength={PROFILE_TEXT_MAX} value={values.cohort} onChange={set("cohort")} placeholder="第 32 屆" />}
        </Field>
        <ReadOnlyField label="Email" value={email} />
        <Button type="submit" variant="primary" loading={pending} className="w-full">
          {pending ? "儲存中…" : "繼續"}
        </Button>
      </form>
    </Shell>
  );
}

function ProfilePreview({ values }: { values: Values }) {
  const name = values.displayName.trim() || "你的名字";
  const sub = [values.title, values.cohort].filter(Boolean).join("・") || "職稱・屆數";
  const me = <Person key="me" name={name} size={16} />;
  return (
    <MiniApp active="廠商" user={{ name, sub }}>
      <MiniTable columns={["廠商", "負責人", "最後聯絡"]} rows={10} cells={[[undefined, me], [undefined, me], [], [undefined, me]]} />
    </MiniApp>
  );
}
