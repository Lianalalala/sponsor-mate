"use client";

import { IconTasks } from "@/components/ui";

import TasksView from "../../(app)/tasks/tasks-view";

import { CHEN, LEAD, LEAD_TASKS, MEMBER_TASKS } from "./data";
import { PreviewSection, Screen } from "./frame";

// 待辦（M8）：真正的 tasks-view.tsx，資料是 lib/tasks/compute.ts 用示範資料算出來的。
// 列上的「打開／審核／請 Agent 擬稿」都被 PreviewGuard 擋下（不會讀卡片、不會換頁）；類別可以展開收合。

export default function TasksSection() {
  return (
    <PreviewSection id="tasks" title="待辦" description="依角色由程式算出來：公關長 5 類、組員 3 類；0 筆的類別收起來。">
      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label={`公關長（${LEAD.name}）`} title="待辦" icon={<IconTasks />}>
          <TasksView categories={LEAD_TASKS} role="pr_lead" />
        </Screen>
        <Screen label={`組員（${CHEN.name}）`} title="待辦" icon={<IconTasks />}>
          <TasksView categories={MEMBER_TASKS} role="member" />
        </Screen>
      </div>
    </PreviewSection>
  );
}
