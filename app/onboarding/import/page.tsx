import { redirect } from "next/navigation";

import OnboardingShell, { ui } from "@/components/onboarding/shell";
import { loadOnboarding } from "@/lib/onboarding/current";

export const metadata = { title: "匯入舊資料｜最強一人公關部" };

// D-014：Data washing machine 是獨立功能，onboarding 只放入口；舊資料不一定一次到齊，所以可以跳過。
export default async function ImportStep() {
  const { user, panel } = await loadOnboarding();
  if (!user) redirect("/onboarding");
  if (user.role !== "pr_lead") redirect("/start");
  if (panel?.kind !== "ready") redirect("/onboarding/database");
  return (
    <OnboardingShell
      step="import"
      back="/onboarding/database"
      title="匯入廠商資料"
      description="把歷屆的廠商名單（Excel／CSV）丟進來，確認一次欄位對應，整理好的廠商就會直接寫進廠商名單；疑似重複的由你決定要不要合併。目前只匯入廠商和聯絡方式。"
      preview={<WashPreview />}
    >
      <div className="space-y-3">
        <a href="/import" className={ui.primary + " block"}>
          開始匯入
        </a>
        <a href="/onboarding/invite" className={ui.quiet}>
          稍後再匯入
        </a>
      </div>
      <p className="mt-6 text-xs leading-relaxed text-ink-muted">之後也可以從首頁再進來匯入。</p>
    </OnboardingShell>
  );
}

function WashPreview() {
  return (
    <div className={`${ui.card} space-y-3`}>
      {[
        ["上傳", "Excel／CSV"],
        ["對應欄位", "系統先猜好，你確認一次"],
        ["整理", "可確定的直接寫進廠商名單"],
        ["疑似重複", "由你決定合併或分開"],
      ].map(([title, sub], i) => (
        <div key={title} className="flex items-center gap-3">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-soft text-xs text-rose-strong">{i + 1}</span>
          <p className="text-sm text-ink">
            {title} <span className="text-ink-muted">・{sub}</span>
          </p>
        </div>
      ))}
    </div>
  );
}
