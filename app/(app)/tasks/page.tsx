import type { Metadata } from "next";
import { Suspense } from "react";

import { Callout, IconTasks, PageBody, PageHeader } from "@/components/ui";
import { PageSkeleton } from "@/components/ui/skeleton";
import { getRequestTasks } from "@/lib/tasks/request";

import { requireRole } from "../require-role";
import TasksView from "./tasks-view";

export const metadata: Metadata = { title: "待辦", robots: { index: false } };

// 待辦（M8）：依角色用程式算出要處理的事（lib/tasks/compute.ts），不呼叫 AI。
//   公關長：分配廠商、待寫信邀約、待核准、寄送結果待確認、匯入待核對
//   組員：待寫信邀約、草稿待確認、送審被退回
async function Tasks() {
  const user = await requireRole("member");
  const tasks = await getRequestTasks();
  return (
    <>
      <PageHeader title="待辦" icon={<IconTasks />} />
      <PageBody width="narrow">
        {tasks.status === "ok" ? (
          <TasksView categories={tasks.categories} role={user.role} />
        ) : (
          <Callout tone="error">暫時讀不到社團資料，請稍後重新整理。如果一直出現，請公關長確認社團 Google 帳號的連接。</Callout>
        )}
      </PageBody>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" title="待辦" />}>
      <Tasks />
    </Suspense>
  );
}
