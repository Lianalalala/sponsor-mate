// 讓人看得到 Agent 在做什麼（M6 P1）：工具執行時顯示的步驟文字。純函式，不含任何資料內容以外的推測。
//   例：「✓ 查詢廠商名單（32 家）」「⋯ 擬第 2／5 封邀約信」

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "step"; id: string; state: "running" | "done" | "error"; label: string }
  | { type: "done"; reply: unknown }
  | { type: "error"; message: string };

const RUNNING: Record<string, string> = {
  list_events: "查詢活動紀錄",
  show_create_event_card: "準備建立活動卡片",
  list_vendors: "查詢廠商名單",
  list_invitations: "查詢邀約信",
  write_invitations: "擬邀約信",
  rewrite_invitation: "用最新資料重寫邀約信",
  propose_vendor: "檢查要新增的廠商",
  propose_vendor_update: "檢查要修改的廠商資料",
  today_send_quota: "查詢今天的寄信額度",
  list_members: "查詢成員名單",
  propose_assignment: "準備分配確認卡",
  suggest_assignment: "計算平均分配方案",
};

export function runningLabel(toolName: string): string {
  return RUNNING[toolName] ?? "處理中";
}

const count = (value: unknown) => (Array.isArray(value) ? value.length : null);

/** 工具完成後的步驟文字：只用工具結果裡的數字（家數、封數），不放廠商名稱或信件內容 */
export function doneLabel(toolName: string, output: unknown): string {
  const o = (output ?? {}) as Record<string, unknown>;
  const base = runningLabel(toolName);
  switch (toolName) {
    case "list_events": {
      const n = count(o.events);
      return n === null ? base : n === 0 ? `${base}（還沒有活動）` : `${base}（${n} 個）`;
    }
    case "list_members":
      return typeof o.total === "number" ? `${base}（${o.total} 人）` : base;
    case "list_vendors":
      return typeof o.total === "number" ? `${base}（${o.total} 家）` : base;
    case "list_invitations": {
      const n = Array.isArray(output) ? output.reduce((sum: number, e) => sum + (count((e as { drafts?: unknown }).drafts) ?? 0), 0) : null;
      return n === null ? base : `${base}（${n} 封）`;
    }
    case "write_invitations": {
      const n = Array.isArray(output) ? output.filter((r) => /寫好了|已經有草稿/.test(String((r as { result?: unknown }).result))).length : null;
      return n === null ? base : `擬好 ${n} 封邀約信`;
    }
    case "today_send_quota":
      return typeof o.remaining === "number" ? `${base}（還能寄 ${o.remaining} 封）` : base;
    default:
      return base;
  }
}

/** 寫多封信時的進度：「擬第 2／5 封邀約信」 */
export function progressLabel(index: number, total: number): string {
  return `擬第 ${index + 1}／${total} 封邀約信`;
}
