"use client";

import { useState } from "react";

import Shell, { MiniApp, MiniCard, MiniTable, Notice } from "@/components/onboarding/shell";
import { Callout, Field, IconDrive, IconMail, Input } from "@/components/ui";
import { NativeForm, SubmitButton } from "@/components/ui/native-form";
import { CLUB_NAME_MAX_LENGTH } from "@/lib/club-name";

// 只為了讓右邊預覽即時顯示輸入的社團名稱才做成 client component；
// 表單仍然是原生 POST 到 /api/club/connect/start，流程不變；NativeForm 讓按鈕按下後立刻轉圈、不能重按（F3）。
export function ClubForm({
  email,
  userName,
  notice,
}: {
  email: string;
  userName: string;
  notice: { kind: "success" | "info" | "error"; message: string } | null;
}) {
  const [clubName, setClubName] = useState("");
  return (
    <Shell
      step="club"
      back="/onboarding/profile"
      title="連接社團帳號"
      description={
        <>
          <p>用社團的 Google 帳號授權兩件事：從社團信箱寄信、在社團雲端硬碟建立資料庫試算表。系統讀不到社團信箱裡的信。</p>
          <p className="mt-2">完成後你會成為這個社團的公關長。</p>
        </>
      }
      preview={
        <MiniApp
          club={clubName.trim() || "示範社團"}
          active="寄信"
          user={{ name: userName || "王小明", sub: "公關長" }}
          overlay={
            <MiniCard title="社團 Google 帳號">
              <div className="space-y-2">
                {[
                  { title: "寄信", sub: "只能寄出，讀不到社團信箱", Icon: IconMail },
                  { title: "雲端硬碟", sub: "只能存取系統建立的那份試算表", Icon: IconDrive },
                ].map(({ title, sub, Icon }) => (
                  <div key={title} className="flex items-start gap-2">
                    <Icon size={14} className="mt-0.5 text-text-muted" />
                    <div>
                      <p className="text-caption font-medium text-text">{title}</p>
                      <p className="text-caption text-text-muted">{sub}</p>
                    </div>
                  </div>
                ))}
              </div>
            </MiniCard>
          }
        >
          <MiniTable columns={["收件廠商", "寄件人", "寄出時間"]} rows={10} />
        </MiniApp>
      }
    >
      {notice && <Notice kind={notice.kind} message={notice.message} />}
      <NativeForm method="post" action="/api/club/connect/start" className="space-y-4">
        <Field label="社團名稱" required>
          {(p) => (
            <Input
              {...p}
              name="clubName"
              required
              maxLength={CLUB_NAME_MAX_LENGTH}
              placeholder="台大熱舞社"
              value={clubName}
              onChange={(e) => setClubName(e.target.value)}
            />
          )}
        </Field>
        <Callout tone="info">
          按下後 Google 會請你選帳號，請選<strong className="font-medium">社團的</strong>帳號，不是你的個人帳號。授權畫面請勾選全部權限。
        </Callout>
        <SubmitButton variant="primary" className="w-full" pendingLabel="正在前往 Google…">
          連接社團帳號
        </SubmitButton>
      </NativeForm>
      <p className="mt-6 text-caption text-text-muted">
        你是組員嗎？請公關長在系統裡邀請 {email}，被邀請後重新整理這一頁就可以進去。
      </p>
    </Shell>
  );
}
