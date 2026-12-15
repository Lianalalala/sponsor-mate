// 草稿與寄信 API 的權限（M8／M9）：公關長全部可以；組員只能操作分配給自己的「廠商×活動」。
// 在 API 層強制檢查（不能只靠前端或 Agent 的 prompt）。純邏輯＋可注入的讀取函式，方便離線測試。
//
//   edit    生成、修改、重寫、讀卡片：公關長，或被分配的組員
//   send    核准並寄出：公關長，或被分配、而且社團開了「組員可自行寄信」的組員
//   submit  送公關長審核：被分配的組員（公關長不用送審）
//   review  核准別人送審的信、退回：只有公關長

import type { MemberRole } from "../members.ts";

export type DraftAction = "edit" | "send" | "submit" | "review";

export interface DraftAccessDeps {
  assigneeOf(eventId: string, vendorId: string): Promise<string | null>;
  draftTarget(draftId: string): Promise<{ eventId: string; vendorId: string } | null>;
  membersCanSend(): Promise<boolean>;
}

export type DraftAccess =
  | { ok: true; eventId: string | null; vendorId: string | null }
  | { ok: false; status: 400 | 403 | 404; message: string };

export async function authorizeDraft(
  deps: DraftAccessDeps,
  actor: { email: string; role: MemberRole },
  target: { eventId: string; vendorId: string } | { draftId: string },
  action: DraftAction,
): Promise<DraftAccess> {
  if (action === "review" && actor.role !== "pr_lead") return { ok: false, status: 403, message: "只有公關長可以核准或退回組員送審的信。" };
  if (action === "submit" && actor.role === "pr_lead") return { ok: false, status: 400, message: "公關長可以直接核准並寄出，不用送審。" };
  const resolved = "draftId" in target ? await deps.draftTarget(target.draftId) : target;
  if (!resolved) return actor.role === "pr_lead" ? { ok: true, eventId: null, vendorId: null } : { ok: false, status: 404, message: "找不到這封草稿，請重新整理。" };
  if (actor.role === "pr_lead") return { ok: true, ...resolved };
  const assignee = await deps.assigneeOf(resolved.eventId, resolved.vendorId);
  if (assignee !== actor.email.trim().toLowerCase()) return { ok: false, status: 403, message: "這家廠商沒有分配給你，請找公關長分配。" };
  if (action === "send" && !(await deps.membersCanSend())) {
    return { ok: false, status: 403, message: "社團還沒開放組員自行寄信，請按「送公關長審核」。" };
  }
  return { ok: true, ...resolved };
}
