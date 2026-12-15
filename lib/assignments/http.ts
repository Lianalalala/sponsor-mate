// 分配廠商的 API（公關長）。只能在伺服器端 import。
//   POST /api/assignments  { eventId, entries: [{ vendorId, assigneeEmail | null }] }
//     assigneeEmail＝null 代表取消分配；回傳 previous（變更前的狀態），前端「復原」時原樣送回來。
// 權限：guard 檢查來源、登入、公關長；service 再用最新的廠商名單、活動紀錄、成員名單檢查一次。

import { getDb } from "../db/index.ts";
import { fail, guard, json } from "../events/http.ts";
import { listEvents, type Lead } from "../events/service.ts";
import { loadVendors } from "../mail-drafts/service.ts";
import { applyAssignments, MAX_ENTRIES, type AssignmentDeps } from "./service.ts";
import { applyAssignmentEntries, type AssignmentEntry } from "./store.ts";

const EVENT_ID = /^E-\d+$/;
const VENDOR_ID = /^V-\d+$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

export function parseEntries(value: unknown): AssignmentEntry[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ENTRIES) return null;
  const out: AssignmentEntry[] = [];
  for (const item of value) {
    const e = item as { vendorId?: unknown; assigneeEmail?: unknown } | null;
    if (!e || typeof e.vendorId !== "string" || !VENDOR_ID.test(e.vendorId)) return null;
    if (e.assigneeEmail !== null && (typeof e.assigneeEmail !== "string" || !EMAIL.test(e.assigneeEmail.trim()))) return null;
    out.push({ vendorId: e.vendorId, assigneeEmail: e.assigneeEmail === null ? null : e.assigneeEmail.trim().toLowerCase() });
  }
  return out;
}

export function realAssignmentDeps(lead: Lead): AssignmentDeps {
  const db = getDb();
  return {
    loadVendors: () => loadVendors(lead),
    loadEvents: () => listEvents(lead),
    listMemberEmails: async () => (await db.selectFrom("club_member").select("email").where("club_id", "=", lead.clubId).execute()).map((r) => r.email),
    applyEntries: (eventId, actor, entries) => applyAssignmentEntries(db, { clubId: lead.clubId, eventId, actor, entries }),
  };
}

export const assignHandler = guard(async (request, lead) => {
  const body = (await request.json().catch(() => null)) as { eventId?: unknown; entries?: unknown } | null;
  const entries = parseEntries(body?.entries);
  if (!body || typeof body.eventId !== "string" || !EVENT_ID.test(body.eventId) || !entries) {
    return fail(400, "資料格式不正確，請重新整理頁面再試。");
  }
  // guard 已確認是公關長
  const result = await applyAssignments(realAssignmentDeps(lead), { email: lead.email, role: "pr_lead" }, { eventId: body.eventId, entries });
  if (!result.ok) return fail(result.code === "not_lead" ? 403 : 400, result.message);
  return json({ ok: true, previous: result.previous });
});
