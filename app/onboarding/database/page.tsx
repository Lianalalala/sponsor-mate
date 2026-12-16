import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import { redirect } from "next/navigation";

import OnboardingShell, { MiniApp, MiniTable, Notice } from "@/components/onboarding/shell";
import { ButtonLink, Callout, buttonClass, cn } from "@/components/ui";
import { NativeForm, SubmitButton } from "@/components/ui/native-form";
import { loadOnboarding } from "@/lib/onboarding/current";
import { provisionNotice } from "@/lib/provisioning/messages";

export const metadata = { title: "建立社團資料庫｜最強一人公關部" };

// 按鈕送到既有的 /api/club/spreadsheet，完成後直接導回這一頁（F3：不經過「/」）（防重複建立、失敗恢復都在那裡和資料庫，D-033 同一套原則）。
// 讀登入者（headers／資料庫）放在頁面自己的 Suspense 裡：onboarding 各步驟之間換頁時，
// layout 的 Suspense 已經掛著、接不到這一頁，沒有這層會被 Next 判定為 blocking route（12/16 G3）。
export default function DatabaseStep(props: PageProps<"/onboarding/database">) {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <DatabaseStepContent {...props} />
    </Suspense>
  );
}

async function DatabaseStepContent(props: PageProps<"/onboarding/database">) {
  const [{ user, panel }, params] = await Promise.all([loadOnboarding(), props.searchParams]);
  if (!user) redirect("/onboarding");
  if (user.role !== "pr_lead") redirect("/start");
  const notice = provisionNotice(params);
  return (
    <OnboardingShell
      step="database"
      back="/onboarding/club/confirm"
      title="建立社團資料庫"
      description="在社團帳號的 Google 雲端硬碟建立一份試算表，廠商名單、往來紀錄、寄信紀錄都存在這裡。資料屬於社團，換屆時跟著社團帳號交接。"
      preview={<SheetPreview />}
    >
      {notice && <Notice kind={notice.kind} message={notice.message} />}
      {panel?.kind === "ready" ? (
        <div className="space-y-2">
          <a href={panel.url} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md", "w-full")}>
            查看社團資料庫
          </a>
          <ButtonLink href="/onboarding/import" variant="primary" className="w-full">
            下一步
          </ButtonLink>
        </div>
      ) : panel?.kind === "in_progress" ? (
        <Callout tone="info">正在建立中，請過一分鐘後重新整理這個頁面。</Callout>
      ) : panel?.kind === "needs_review" ? (
        <Callout tone="error">
          上次建立時發生狀況，已暫停。請先看看社團雲端硬碟裡有沒有新的試算表（不要刪除），再聯絡專案開發者核對。
        </Callout>
      ) : (
        <NativeForm method="post" action="/api/club/spreadsheet" className="space-y-4">
          <p className="text-table text-text-muted">一個社團只會建立一份；按下後約需數秒，請等頁面跳轉，不用重按。</p>
          <SubmitButton variant="primary" className="w-full" pendingLabel="建立中…">
            建立資料庫
          </SubmitButton>
        </NativeForm>
      )}
    </OnboardingShell>
  );
}

function SheetPreview() {
  const tabs = ["廠商名單", "活動紀錄", "往來紀錄", "寄信紀錄", "舊資料暫存"];
  return (
    <MiniApp active="廠商">
      <MiniTable columns={["廠商", "聯絡人", "Email", "產業"]} rows={11} />
      <div className="mt-2 flex flex-wrap gap-1">
        {tabs.map((tab, i) => (
          <span
            key={tab}
            className={cn(
              "rounded-control border px-1.5 py-0.5 text-caption",
              i === 0 ? "border-border-strong bg-canvas font-medium text-text" : "border-border bg-surface text-text-muted",
            )}
          >
            {tab}
          </span>
        ))}
      </div>
    </MiniApp>
  );
}
