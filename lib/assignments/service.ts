// 分配廠商（M7）：使用者在確認卡或廠商表格按「確認分配」時呼叫。只能在伺服器端 import。
// 寫入前一律用最新資料再檢查（rules.ts）；任何一家不通過就整批不寫，回傳原因。
// Agent 的工具不呼叫這裡（D-038）：Agent 只產生確認卡，按下確認才會走到這裡。

import type { MemberRole } from "../members.ts";
import { checkAssignment, type AssignFailure } from "./rules.ts";
import type { AssignmentEntry } from "./store.ts";

export interface AssignActor {
  email: string;
  role: MemberRole | null;
}

export interface AssignmentDeps {
  loadVendors(): Promise<readonly { id: string; name: string; stopContact: boolean }[]>;
  loadEvents(): Promise<readonly { id: string; name: string; status: string }[]>;
  listMemberEmails(): Promise<readonly string[]>;
  applyEntries(eventId: string, actor: string, entries: readonly AssignmentEntry[]): Promise<AssignmentEntry[]>;
}

export type ApplyResult =
  | { ok: true; previous: AssignmentEntry[] }
  | { ok: false; code: AssignFailure | "invalid"; message: string };

export const MAX_ENTRIES = 500;

export async function applyAssignments(
  deps: AssignmentDeps,
  actor: AssignActor,
  input: { eventId: string; entries: readonly AssignmentEntry[] },
): Promise<ApplyResult> {
  if (actor.role !== "pr_lead") return { ok: false, code: "not_lead", message: "只有公關長可以分配廠商。" };
  if (input.entries.length === 0 || input.entries.length > MAX_ENTRIES || new Set(input.entries.map((e) => e.vendorId)).size !== input.entries.length) {
    return { ok: false, code: "invalid", message: "資料格式不正確，請重新整理頁面再試。" };
  }
  const [vendors, events, members] = await Promise.all([deps.loadVendors(), deps.loadEvents(), deps.listMemberEmails()]);
  const event = events.find((e) => e.id === input.eventId);
  for (const entry of input.entries) {
    const checked = checkAssignment({
      actorRole: actor.role, assigneeEmail: entry.assigneeEmail, memberEmails: members,
      vendor: vendors.find((v) => v.id === entry.vendorId), event,
    });
    if (!checked.ok) return checked;
  }
  const previous = await deps.applyEntries(input.eventId, actor.email, input.entries.map((e) => ({
    vendorId: e.vendorId, assigneeEmail: e.assigneeEmail === null ? null : e.assigneeEmail.trim().toLowerCase(),
  })));
  return { ok: true, previous };
}
