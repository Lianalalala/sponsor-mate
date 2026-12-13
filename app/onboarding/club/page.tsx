import { redirect } from "next/navigation";

import OnboardingShell, { Notice, ui } from "@/components/onboarding/shell";
import { CLUB_NAME_MAX_LENGTH } from "@/lib/club-name";
import { connectNotice } from "@/lib/club-connect/messages";
import { loadOnboarding } from "@/lib/onboarding/current";

export const metadata = { title: "連接社團帳號｜最強一人公關部" };

// 表單送到既有的 /api/club/connect/start（D-029：先填社團名稱再授權），流程不變；
// Google 授權完導回首頁，首頁再帶到「確認社團資料」。
export default async function ClubStep(props: PageProps<"/onboarding/club">) {
  const [{ user, profile }, params] = await Promise.all([loadOnboarding(), props.searchParams]);
  if (!user) redirect("/onboarding");
  if (!profile) redirect("/onboarding/profile");
  if (user.role) redirect("/start");
  const notice = connectNotice(params);
  return (
    <OnboardingShell
      step="club"
      back="/onboarding/profile"
      title="連接社團帳號"
      description={
        <>
          <p>用社團的 Google 帳號授權兩件事：從社團信箱寄信、在社團雲端硬碟建立資料庫試算表。系統讀不到社團信箱裡的信。</p>
          <p className="mt-3">完成後你會成為這個社團的公關長。</p>
        </>
      }
      preview={<ClubPreview />}
    >
      {notice && <Notice kind={notice.kind} message={notice.message} />}
      <form method="post" action="/api/club/connect/start" className="space-y-5">
        <label className={ui.label}>
          社團名稱 <span className="text-rose-strong">*</span>
          <input name="clubName" required maxLength={CLUB_NAME_MAX_LENGTH} placeholder="台大熱舞社" className={ui.input} />
        </label>
        <p className="rounded-lg bg-rose-soft px-4 py-3 text-sm leading-relaxed text-ink">
          按下後 Google 會請你選帳號，請選<strong className="font-medium">社團的</strong>帳號，不是你的個人帳號。授權畫面請勾選全部權限。
        </p>
        <button type="submit" className={ui.primary}>
          連接社團帳號
        </button>
      </form>
      <p className="mt-6 text-sm text-ink-muted">
        你是組員嗎？請公關長在系統裡邀請 {user.email}，被邀請後重新整理這一頁就可以進去。
      </p>
    </OnboardingShell>
  );
}

function ClubPreview() {
  return (
    <div className={`${ui.card} space-y-3`}>
      {[
        ["寄信", "只能寄出，讀不到社團信箱"],
        ["雲端硬碟", "只能存取系統建立的那份試算表"],
      ].map(([title, sub]) => (
        <div key={title} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose" />
          <div>
            <p className="text-sm text-ink">{title}</p>
            <p className="text-xs text-ink-muted">{sub}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
