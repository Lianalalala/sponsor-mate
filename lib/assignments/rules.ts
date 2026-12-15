// 分配廠商的寫入前檢查（M7）。純函式：伺服器在使用者按「確認分配」時用最新資料再檢查一次。
//   操作者必須是公關長、被分配的人必須是這個社團的成員、廠商與活動要存在、廠商沒有要求停止聯絡。

import type { MemberRole } from "../members.ts";

export type AssignFailure = "not_lead" | "not_member" | "vendor_missing" | "event_missing" | "stop_contact";

export type AssignCheck = { ok: true } | { ok: false; code: AssignFailure; message: string };

export const CLOSED_EVENT_STATUSES: readonly string[] = ["歷史"];

export function checkAssignment(input: {
  actorRole: MemberRole | null;
  /** null＝取消分配（不檢查人與停止聯絡） */
  assigneeEmail: string | null;
  memberEmails: readonly string[];
  vendor: { id: string; name: string; stopContact: boolean } | undefined;
  event: { id: string; name: string; status: string } | undefined;
}): AssignCheck {
  if (input.actorRole !== "pr_lead") return { ok: false, code: "not_lead", message: "只有公關長可以分配廠商。" };
  if (!input.event || CLOSED_EVENT_STATUSES.includes(input.event.status)) {
    return { ok: false, code: "event_missing", message: "找不到這個活動（或已經是歷史活動），請重新整理。" };
  }
  if (!input.vendor) return { ok: false, code: "vendor_missing", message: "廠商名單裡找不到這家廠商，請重新整理。" };
  if (input.assigneeEmail === null) return { ok: true };
  const email = input.assigneeEmail.trim().toLowerCase();
  if (!input.memberEmails.map((e) => e.toLowerCase()).includes(email)) {
    return { ok: false, code: "not_member", message: "只能分配給這個社團的成員，請先到成員與權限頁邀請他。" };
  }
  if (input.vendor.stopContact) {
    return { ok: false, code: "stop_contact", message: `「${input.vendor.name}」要求停止聯絡，不能分配。` };
  }
  return { ok: true };
}
