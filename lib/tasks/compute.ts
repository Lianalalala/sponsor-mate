// 待辦（M8）：依角色用程式算出要處理的事，不呼叫 AI。純函式。
//   公關長 5 類：分配廠商、待寫信邀約、待核准、寄送結果待確認、匯入待核對
//   組員 3 類：待寫信邀約、草稿待確認、送審被退回
// 每家廠商只寄一封（催信這次不做）：寄出、寄送中、寄送結果待確認的廠商不再出現在「寫信」類。

import { DONE_STATUSES, type DraftStatus } from "./status.ts";

export type TaskRole = "pr_lead" | "member";

export type TaskCategoryKey = "assign" | "write" | "approve" | "send_unknown" | "import_review" | "drafts" | "rejected";

export interface TaskInput {
  events: readonly { id: string; name: string; status: string }[];
  vendors: readonly { id: string; name: string; stopContact: boolean; hasEmail: boolean }[];
  assignments: readonly { eventId: string; vendorId: string; assigneeEmail: string }[];
  drafts: readonly { draftId: string; eventId: string; vendorId: string; status: DraftStatus; rejectNote: string | null; createdBy: string }[];
  /** 需要人工核對的匯入批次數（只有公關長會用到） */
  importNeedsReview: number;
}

export interface TaskItem {
  /** 列表的 key */
  id: string;
  eventId?: string;
  eventName?: string;
  vendorId?: string;
  vendorName?: string;
  draftId?: string;
  /** 「分配廠商」：這個活動還有幾家未分配 */
  count?: number;
  status?: DraftStatus | "assigned";
  hasEmail?: boolean;
  rejectNote?: string | null;
  /** 送審的人（待核准） */
  submittedBy?: string;
}

export interface TaskCategory {
  key: TaskCategoryKey;
  label: string;
  /** 顯示的數量：分配廠商是未分配的家數，其他是筆數 */
  count: number;
  items: TaskItem[];
}

export const TASK_LABELS: Record<TaskCategoryKey, string> = {
  assign: "分配廠商",
  write: "待寫信邀約",
  approve: "待核准",
  send_unknown: "寄送結果待確認",
  import_review: "匯入待核對",
  drafts: "草稿待確認",
  rejected: "送審被退回",
};

const ORDER: Record<TaskRole, TaskCategoryKey[]> = {
  pr_lead: ["assign", "write", "approve", "send_unknown", "import_review"],
  member: ["write", "drafts", "rejected"],
};

/** 還在招商的活動（歷史、招商結束、活動結束的不再列待辦） */
export const INACTIVE_EVENT_STATUSES: readonly string[] = ["歷史", "招商結束", "活動結束"];
export const isActiveEvent = (status: string) => !INACTIVE_EVENT_STATUSES.includes(status);

const key = (eventId: string, vendorId: string) => `${eventId}\u0000${vendorId}`;

export function computeTasks(role: TaskRole, me: string, input: TaskInput): TaskCategory[] {
  const email = me.trim().toLowerCase();
  const events = input.events.filter((e) => isActiveEvent(e.status));
  const eventName = new Map(input.events.map((e) => [e.id, e.name]));
  const vendors = new Map(input.vendors.map((v) => [v.id, v]));
  const assignments = new Map(input.assignments.map((a) => [key(a.eventId, a.vendorId), a.assigneeEmail]));
  const drafts = new Map(input.drafts.map((d) => [key(d.eventId, d.vendorId), d]));
  const activeIds = new Set(events.map((e) => e.id));
  const out = new Map<TaskCategoryKey, TaskItem[]>(ORDER[role].map((k) => [k, []]));
  const push = (k: TaskCategoryKey, item: TaskItem) => out.get(k)?.push(item);

  // 分配給我的廠商×活動（只看還在招商的活動、廠商名單裡還在、沒有要求停止聯絡）
  for (const a of input.assignments) {
    if (a.assigneeEmail !== email || !activeIds.has(a.eventId)) continue;
    const vendor = vendors.get(a.vendorId);
    if (!vendor || vendor.stopContact) continue;
    const draft = drafts.get(key(a.eventId, a.vendorId));
    const status = draft?.status;
    if (status && DONE_STATUSES.includes(status)) continue;
    const base: TaskItem = {
      id: key(a.eventId, a.vendorId), eventId: a.eventId, eventName: eventName.get(a.eventId) ?? a.eventId,
      vendorId: vendor.id, vendorName: vendor.name, hasEmail: vendor.hasEmail, draftId: draft?.draftId, status: status ?? "assigned",
      rejectNote: draft?.rejectNote ?? null,
    };
    if (role === "pr_lead") {
      // 公關長自己寫的信不用送審；已送審的出現在「待核准」
      if (status !== "in_review") push("write", base);
    } else if (!draft) push("write", base);
    else if (status === "rejected") push("rejected", base);
    else if (status === "draft" || status === "approved" || status === "failed") push("drafts", base);
  }

  if (role === "pr_lead") {
    for (const event of events) {
      let unassigned = 0;
      for (const v of input.vendors) {
        if (v.stopContact || assignments.has(key(event.id, v.id))) continue;
        const status = drafts.get(key(event.id, v.id))?.status;
        if (status && DONE_STATUSES.includes(status)) continue; // 沒分配就先寄出的也不用再分
        unassigned += 1;
      }
      if (unassigned > 0) push("assign", { id: `assign-${event.id}`, eventId: event.id, eventName: event.name, count: unassigned });
    }
    for (const d of input.drafts) {
      const vendor = vendors.get(d.vendorId);
      const item: TaskItem = {
        id: d.draftId, draftId: d.draftId, eventId: d.eventId, eventName: eventName.get(d.eventId) ?? d.eventId,
        vendorId: d.vendorId, vendorName: vendor?.name ?? d.vendorId, status: d.status, hasEmail: vendor?.hasEmail,
        submittedBy: assignments.get(key(d.eventId, d.vendorId)) ?? d.createdBy,
      };
      if (d.status === "in_review") push("approve", item);
      else if (d.status === "unknown") push("send_unknown", item);
    }
    if (input.importNeedsReview > 0) push("import_review", { id: "import-review", count: input.importNeedsReview });
  }

  return ORDER[role].map((k) => {
    const items = out.get(k) ?? [];
    const count = k === "assign" || k === "import_review" ? items.reduce((n, i) => n + (i.count ?? 0), 0) : items.length;
    return { key: k, label: TASK_LABELS[k], count, items };
  });
}

/** 側邊欄「待辦」徽章：要處理的筆數（分配廠商每個活動算 1 筆，匯入待核對算 1 筆） */
export function taskBadge(categories: readonly TaskCategory[]): number {
  return categories.reduce((n, c) => n + c.items.length, 0);
}
