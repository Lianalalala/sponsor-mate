// 首頁 Agent 依角色能用哪些工具（M8）。純函式；chat.ts 用 selectTools 只把清單裡的工具交給模型。
// 成員名單（list_members，含 Email）只給公關長：跟「成員與權限」頁一樣只有公關長看得到；組員也沒有分配工具，用不到。
// 組員：只能看／寫分配給自己的廠商（工具內部也會再檢查，見 chat.ts 的 memberScope），不能分配、不能建立活動、不能新增或修改廠商。
// 兩種角色都沒有寄出、核准、送審、退回的工具（D-038）：那些只能由人按卡片上的按鈕。

import type { MemberRole } from "../members.ts";

export const LEAD_TOOLS = [
  "list_events", "show_create_event_card", "list_vendors", "list_invitations", "write_invitations", "rewrite_invitation",
  "propose_vendor", "propose_vendor_update", "today_send_quota", "list_members", "propose_assignment", "suggest_assignment",
] as const;

export const MEMBER_TOOLS = ["list_events", "list_vendors", "list_invitations", "write_invitations", "rewrite_invitation", "today_send_quota"] as const;

export type ToolName = (typeof LEAD_TOOLS)[number];

export function toolNamesFor(role: MemberRole): readonly ToolName[] {
  return role === "pr_lead" ? LEAD_TOOLS : MEMBER_TOOLS;
}

/** 只留下這個角色可以用的工具；清單外的一律拿掉 */
export function selectTools<T extends Record<string, unknown>>(all: T, role: MemberRole): Partial<T> {
  const allowed = new Set<string>(toolNamesFor(role));
  return Object.fromEntries(Object.entries(all).filter(([name]) => allowed.has(name))) as Partial<T>;
}

/** 組員只能操作分配給自己的「廠商×活動」 */
export function memberCanWorkOn(assignments: readonly { eventId: string; vendorId: string; assigneeEmail: string }[], me: string, eventId: string, vendorId: string): boolean {
  const email = me.trim().toLowerCase();
  return assignments.some((a) => a.eventId === eventId && a.vendorId === vendorId && a.assigneeEmail === email);
}
