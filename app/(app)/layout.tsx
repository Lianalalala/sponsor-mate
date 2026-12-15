import { Suspense, type ReactNode } from "react";

import AppSidebar from "@/components/app-sidebar";
import { ROLE_LABEL } from "@/lib/members";
import { getRequestUser } from "@/lib/request-user";
import { taskBadge } from "@/lib/tasks/compute";
import { getRequestSetup, getRequestTasks } from "@/lib/tasks/request";

// 登入後各頁共用的外框：左側邊欄＋右邊內容。
// 這裡只讀登入者來「顯示」側邊欄；權限檢查在每一頁的 requireRole 做
// （Next.js 文件提醒 layout 換頁時不會重跑，不能拿來擋權限）。
// M2：登入者與社團名稱跟頁面共用同一次查詢（getRequestUser），不再另外查社團名稱。
async function Sidebar() {
  const user = await getRequestUser().catch(() => null);
  if (!user?.role || !user.clubId) return null; // 頁面本身會把人導走
  // M8：待辦徽章要讀社團試算表，不 await，側邊欄先出來、算好再補上（跟 /tasks 共用同一次計算）
  const badgesLater = getRequestTasks().then((t) => (t.status === "ok" ? { "/tasks": taskBadge(t.categories) } : {}));
  return (
    <AppSidebar
      role={user.role}
      roleLabel={ROLE_LABEL[user.role]}
      clubName={user.clubName ?? ""}
      userName={user.name || user.email}
      badgesLater={badgesLater}
      setupLater={user.role === "pr_lead" ? getRequestSetup() : undefined}
    />
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas text-body text-text md:flex">
      <Suspense fallback={<div aria-hidden="true" className="h-12 border-b border-border bg-surface md:h-screen md:w-60 md:shrink-0 md:border-r md:border-b-0" />}>
        <Sidebar />
      </Suspense>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
