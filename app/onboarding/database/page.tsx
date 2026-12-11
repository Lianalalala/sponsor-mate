import { redirect } from "next/navigation";

import OnboardingShell, { Notice, ui } from "@/components/onboarding/shell";
import { loadOnboarding } from "@/lib/onboarding/current";
import { provisionNotice } from "@/lib/provisioning/messages";

export const metadata = { title: "建立社團資料庫｜最強一人公關部" };

// 按鈕送到既有的 /api/club/spreadsheet（防重複建立、失敗恢復都在那裡和資料庫，D-033 同一套原則）。
export default async function DatabaseStep(props: PageProps<"/onboarding/database">) {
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
        <div className="space-y-3">
          <a href={panel.url} target="_blank" rel="noopener noreferrer" className={ui.secondary + " block"}>
            查看社團資料庫
          </a>
          <a href="/onboarding/import" className={ui.primary + " block"}>
            下一步
          </a>
        </div>
      ) : panel?.kind === "in_progress" ? (
        <p className="rounded-lg bg-rose-soft px-4 py-3 text-sm">正在建立中，請過一分鐘後重新整理這個頁面。</p>
      ) : panel?.kind === "needs_review" ? (
        <p className="rounded-lg bg-[#FBECEA] px-4 py-3 text-sm">
          上次建立時發生狀況，已暫停。請先看看社團雲端硬碟裡有沒有新的試算表（不要刪除），再聯絡專案開發者核對。
        </p>
      ) : (
        <form method="post" action="/api/club/spreadsheet" className="space-y-4">
          <p className="text-sm text-ink-muted">一個社團只會建立一份；按下後約需數秒，請等頁面跳轉，不用重按。</p>
          <button type="submit" className={ui.primary}>
            建立資料庫
          </button>
        </form>
      )}
    </OnboardingShell>
  );
}

function SheetPreview() {
  const tabs = ["① 廠商", "② 活動", "③ 往來紀錄", "④ 信件紀錄", "⑤ 舊資料暫存"];
  return (
    <div className={ui.card}>
      <div className="grid grid-cols-3 gap-1">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className={`h-5 rounded-sm ${i < 3 ? "bg-rose-soft" : "bg-[#F7EDE2]"}`} />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <span key={tab} className="rounded-md border border-line px-2 py-1 text-xs text-ink-muted">
            {tab}
          </span>
        ))}
      </div>
    </div>
  );
}
