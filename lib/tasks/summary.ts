// 首頁今日摘要（M6 P1）：輸入框上方的小卡，數字由待辦純函式算好（不交給 AI）。點了就送出對應的指令給 Agent。純函式。

import type { TaskCategory, TaskCategoryKey } from "./compute.ts";

export interface SummaryChip {
  key: TaskCategoryKey;
  label: string;
  count: number;
  /** 點了之後送給 Agent 的話 */
  prompt: string;
}

const CHIPS: Partial<Record<TaskCategoryKey, { unit: (n: number) => string; prompt: string }>> = {
  write: { unit: (n) => `${n} 家待寫信`, prompt: "分配給我、還沒寫信的廠商有哪些？" },
  drafts: { unit: (n) => `${n} 封草稿待確認`, prompt: "我有哪些草稿還沒確認？" },
  rejected: { unit: (n) => `${n} 封被退回`, prompt: "我有哪些信被公關長退回？" },
  approve: { unit: (n) => `${n} 封待核准`, prompt: "有哪些組員送審、等我核准的信？" },
  send_unknown: { unit: (n) => `${n} 封寄送結果待確認`, prompt: "有哪些信寄送結果待確認？" },
  assign: { unit: (n) => `${n} 家未分配`, prompt: "還有哪些廠商沒有分配？" },
};

export function summaryChips(categories: readonly TaskCategory[]): SummaryChip[] {
  const out: SummaryChip[] = [];
  for (const c of categories) {
    const def = CHIPS[c.key];
    if (!def || c.count === 0) continue;
    out.push({ key: c.key, label: def.unit(c.count), count: c.count, prompt: def.prompt });
  }
  return out;
}
