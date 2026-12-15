// 讀待辦需要的資料（M8）：社團試算表的廠商與活動、Neon 的分配與草稿狀態、匯入批次。只能在伺服器端 import。
// 讀不到試算表時丟 TasksUnavailable，頁面顯示固定訊息（不含 Google 回應或 token）。

import { listAssignments } from "../assignments/store.ts";
import { getDb } from "../db/index.ts";
import { openClubSheet } from "../import/club-sheet.ts";
import { readExistingSheets } from "../sheets/existing-read.ts";
import { computeTasks, type TaskCategory, type TaskInput, type TaskRole } from "./compute.ts";
import { loadDraftSummaries } from "./drafts.ts";

export interface TaskUser {
  id: string;
  email: string;
  clubId: string;
  role: TaskRole;
}

export async function loadTaskInput(user: TaskUser): Promise<TaskInput> {
  const db = getDb();
  const sheet = await openClubSheet({ id: user.id, email: user.email, name: "", role: user.role, clubId: user.clubId });
  if (sheet.status !== "ok") throw new Error(`sheet_${sheet.status}`);
  const [existing, assignments, drafts, review] = await Promise.all([
    readExistingSheets(sheet.client),
    listAssignments(db, user.clubId),
    loadDraftSummaries(db, user.clubId),
    user.role === "pr_lead"
      ? db.selectFrom("import_batch").select((eb) => eb.fn.countAll<number>().as("n")).where("club_id", "=", user.clubId).where("status", "=", "needs_review").executeTakeFirst()
      : Promise.resolve({ n: 0 }),
  ]);
  return {
    events: existing.events,
    vendors: existing.vendors.map((v) => ({ id: v.id, name: v.name, stopContact: v.stopContact, hasEmail: Boolean(v.email) })),
    assignments: assignments.map((a) => ({ eventId: a.eventId, vendorId: a.vendorId, assigneeEmail: a.assigneeEmail })),
    drafts: drafts.map((d) => ({ draftId: d.draftId, eventId: d.eventId, vendorId: d.vendorId, status: d.state.status, rejectNote: d.state.rejectNote, createdBy: d.createdBy })),
    importNeedsReview: Number(review?.n ?? 0),
  };
}

export async function loadTasks(user: TaskUser): Promise<TaskCategory[]> {
  return computeTasks(user.role, user.email, await loadTaskInput(user));
}
