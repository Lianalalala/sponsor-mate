import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import Link from "next/link";
import { redirect } from "next/navigation";

import OnboardingShell, { MiniApp, MiniCard, MiniTable, quietLink } from "@/components/onboarding/shell";
import { ButtonLink, StatusChip } from "@/components/ui";
import { loadOnboarding } from "@/lib/onboarding/current";

export const metadata = { title: "匯入舊資料｜最強一人公關部" };

// D-014：Data washing machine 是獨立功能，onboarding 只放入口；舊資料不一定一次到齊，所以可以跳過。
// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function ImportStep() {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <ImportStepContent />
    </Suspense>
  );
}

async function ImportStepContent() {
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
      preview={<ImportPreview />}
    >
      <div className="space-y-2">
        {/* 不預載 /import：一載入就會讀社團試算表（同側邊欄的理由）；按下後 ButtonLink 會立刻轉圈 */}
        <ButtonLink href="/import" prefetch={false} variant="primary" className="w-full">
          開始匯入
        </ButtonLink>
        <Link href="/onboarding/invite" className={quietLink}>
          稍後再匯入
        </Link>
      </div>
      <p className="mt-6 text-caption text-text-muted">之後也可以從首頁再進來匯入。</p>
    </OnboardingShell>
  );
}

function ImportPreview() {
  const vendor = (name: string, contact: string) => [name, contact, <StatusChip key="s" status="unassigned" />];
  return (
    <MiniApp
      active="廠商"
      overlayClassName="top-64 -left-6"
      overlay={
        <MiniCard title="匯入舊資料">
          <ol className="space-y-1.5">
            {[
              ["上傳", "Excel／CSV"],
              ["對應欄位", "系統先猜好，你確認一次"],
              ["整理", "可確定的直接寫進廠商名單"],
              ["疑似重複", "由你決定合併或分開"],
            ].map(([title, sub], i) => (
              <li key={title} className="flex items-center gap-2 text-caption">
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-subtle text-text-muted tabular-nums">{i + 1}</span>
                <span className="text-text">{title}</span>
                <span className="truncate text-text-muted">{sub}</span>
              </li>
            ))}
          </ol>
        </MiniCard>
      }
    >
      <MiniTable
        columns={["廠商", "聯絡人", "狀態"]}
        rows={11}
        cells={[vendor("示範咖啡", "王小明"), vendor("示範書店", "陳小華"), vendor("示範飲料", "林小美"), vendor("示範文具", "張小強")]}
      />
    </MiniApp>
  );
}
