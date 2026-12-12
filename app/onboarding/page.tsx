import Link from "next/link";

import OnboardingShell, { Avatar, Notice, ui } from "@/components/onboarding/shell";
import { loadOnboarding } from "@/lib/onboarding/current";
import { isAuthConfigured } from "@/lib/auth";
import { GoogleSignIn, SwitchAccount } from "./google-sign-in";

export const metadata = { title: "開始使用｜最強一人公關部" };

export default async function Welcome(props: PageProps<"/onboarding">) {
  // 已經登入就不自動跳走：顯示是誰，讓人選「用這個帳號繼續」或「換一個帳號」
  const [{ user, profile }, params] = await Promise.all([loadOnboarding(), props.searchParams]);
  return (
    <OnboardingShell
      title="開始使用"
      description={
        <>
          <p>最強一人公關部幫社團公關部整理廠商資料、準備招商信，每一封信都由你確認後才寄出。</p>
          <p className="mt-3">請用你自己的 Google 帳號登入（不是社團帳號）。</p>
        </>
      }
      preview={<WelcomePreview />}
    >
      {params.error && <Notice kind="error" message="登入沒有完成，請再試一次。" />}
      {user ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-lg border border-line bg-cream px-4 py-3">
            <Avatar name={profile?.displayName || user.name || user.email} size={36} />
            <div className="min-w-0">
              <p className="text-sm text-ink-muted">目前登入的是</p>
              <p className="truncate text-ink">{user.email}</p>
            </div>
          </div>
          <Link href="/start" className={ui.primary + " block"}>
            用這個帳號繼續
          </Link>
          <SwitchAccount />
        </div>
      ) : !isAuthConfigured() ? (
        <Notice kind="error" message="登入功能還沒設定完成，請聯絡專案開發者。（AUTH_NOT_CONFIGURED）" />
      ) : (
        <GoogleSignIn />
      )}
      <p className="mt-6 text-xs leading-relaxed text-ink-muted">
        組員請用公關長邀請的那個 Email 登入。社團的 Google 帳號只在下一步「連接社團帳號」時使用。
      </p>
    </OnboardingShell>
  );
}

function WelcomePreview() {
  return (
    <blockquote className="max-w-xs text-center">
      <p className="font-serif text-2xl leading-snug text-ink">「交接時不用再翻三年份的 Excel。」</p>
      <footer className="mt-4 text-sm text-ink-muted">我們想做到的事</footer>
    </blockquote>
  );
}
