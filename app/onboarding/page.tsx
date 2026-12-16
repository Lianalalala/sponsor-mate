import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import OnboardingShell, { MiniApp, MiniTable, Notice } from "@/components/onboarding/shell";
import { Avatar, ButtonLink, StatusChip } from "@/components/ui";
import { loadOnboarding } from "@/lib/onboarding/current";
import { isAuthConfigured } from "@/lib/auth";
import { GoogleSignIn, SwitchAccount } from "./google-sign-in";

export const metadata = { title: "開始使用｜最強一人公關部" };

// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function Welcome(props: PageProps<"/onboarding">) {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <WelcomeContent {...props} />
    </Suspense>
  );
}

async function WelcomeContent(props: PageProps<"/onboarding">) {
  // 已經登入就不自動跳走：顯示是誰，讓人選「用這個帳號繼續」或「換一個帳號」
  const [{ user, profile }, params] = await Promise.all([loadOnboarding(), props.searchParams]);
  return (
    <OnboardingShell
      title="開始使用"
      description={
        <>
          <p>最強一人公關部幫社團公關部整理廠商資料、準備招商信，每一封信都由你確認後才寄出。</p>
          <p className="mt-2">請用你自己的 Google 帳號登入（不是社團帳號）。</p>
        </>
      }
      preview={<WelcomePreview />}
    >
      {params.error && <Notice kind="error" message="登入沒有完成，請再試一次。" />}
      {user ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-card border border-border bg-surface px-3 py-2.5">
            <Avatar name={profile?.displayName || user.name || user.email} size={32} />
            <div className="min-w-0">
              <p className="text-caption text-text-muted">目前登入的是</p>
              <p className="truncate text-body text-text">{user.email}</p>
            </div>
          </div>
          <ButtonLink href="/start" variant="primary" className="w-full">
            用這個帳號繼續
          </ButtonLink>
          <div className="text-center">
            <SwitchAccount />
          </div>
        </div>
      ) : !isAuthConfigured() ? (
        <Notice kind="error" message="登入功能還沒設定完成，請聯絡專案開發者。（AUTH_NOT_CONFIGURED）" />
      ) : (
        <GoogleSignIn />
      )}
      <p className="mt-6 text-caption text-text-muted">
        組員請用公關長邀請的那個 Email 登入。社團的 Google 帳號只在下一步「連接社團帳號」時使用。
      </p>
    </OnboardingShell>
  );
}

function WelcomePreview() {
  return (
    <>
      <p className="absolute top-12 right-10 left-10 text-title font-semibold text-text">從名單傳承到寄信，招商流程一站完成。</p>
      <MiniApp active="廠商" className="top-32">
        <MiniTable
          columns={["廠商", "負責人", "狀態"]}
          rows={10}
          cells={[
            ["示範咖啡", "王小明", <StatusChip key="s" status="sent" />],
            ["示範書店", "王小明", <StatusChip key="s" status="draft" />],
            ["示範飲料", undefined, <StatusChip key="s" status="unassigned" />],
          ]}
        />
      </MiniApp>
    </>
  );
}
