// 廠商頁表格的每一列（M7）：把廠商名單、活動、分配、草稿狀態組成畫面要的資料。純函式。

import { vendorEventStatus, type DraftStatus, type VendorEventStatus } from "../tasks/status.ts";

export interface VendorInfo {
  id: string;
  name: string;
  email: string;
  phone: string;
  contactMethod: string;
  contactInfo: string;
  contactPerson: string;
  note: string;
  stopContact: boolean;
}

export interface VendorRowEvent {
  eventId: string;
  eventName: string;
  assignee: string | null;
  status: VendorEventStatus;
  draftId: string | null;
}

export interface VendorRow extends VendorInfo {
  /** 選取中活動的負責人與狀態 */
  assignee: string | null;
  status: VendorEventStatus;
  draftId: string | null;
  rejectNote: string | null;
  /** ISO 時間；沒有分配也沒有草稿時是 null */
  updatedAt: string | null;
  /** 各活動（不含歷史活動）的負責人與狀態，給詳情面板用 */
  events: VendorRowEvent[];
}

export interface BuildInput {
  vendors: readonly VendorInfo[];
  events: readonly { id: string; name: string; status: string }[];
  assignments: readonly { eventId: string; vendorId: string; assigneeEmail: string; assignedAt: Date }[];
  drafts: readonly { eventId: string; vendorId: string; draftId: string; updatedAt: Date; state: { status: DraftStatus; rejectNote: string | null } }[];
  eventId: string | null;
}

const key = (eventId: string, vendorId: string) => `${eventId}\u0000${vendorId}`;

export function buildVendorRows(input: BuildInput): VendorRow[] {
  const assignments = new Map(input.assignments.map((a) => [key(a.eventId, a.vendorId), a]));
  const drafts = new Map(input.drafts.map((d) => [key(d.eventId, d.vendorId), d]));
  const active = input.events.filter((e) => e.status !== "歷史");
  return input.vendors.map((v) => {
    const perEvent = active.map((e): VendorRowEvent => {
      const a = assignments.get(key(e.id, v.id));
      const d = drafts.get(key(e.id, v.id));
      return { eventId: e.id, eventName: e.name, assignee: a?.assigneeEmail ?? null, status: vendorEventStatus(a?.assigneeEmail ?? null, d?.state.status ?? null), draftId: d?.draftId ?? null };
    });
    const a = input.eventId ? assignments.get(key(input.eventId, v.id)) : undefined;
    const d = input.eventId ? drafts.get(key(input.eventId, v.id)) : undefined;
    const times = [a?.assignedAt, d?.updatedAt].filter((t): t is Date => t instanceof Date).map((t) => t.getTime());
    return {
      ...v,
      assignee: a?.assigneeEmail ?? null,
      status: vendorEventStatus(a?.assigneeEmail ?? null, d?.state.status ?? null),
      draftId: d?.draftId ?? null,
      rejectNote: d?.state.rejectNote ?? null,
      updatedAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
      events: perEvent,
    };
  });
}

export type VendorFilter = "all" | "unassigned" | "mine" | VendorEventStatus;

export function filterVendorRows(rows: readonly VendorRow[], filter: VendorFilter, me: string, query: string): VendorRow[] {
  const q = query.trim().toLocaleLowerCase("zh-TW");
  return rows.filter((r) => {
    if (filter === "mine" && r.assignee !== me.toLowerCase()) return false;
    if (filter !== "all" && filter !== "mine" && r.status !== filter) return false;
    if (!q) return true;
    return [r.name, r.email, r.phone, r.contactInfo, r.contactPerson].some((t) => t.toLocaleLowerCase("zh-TW").includes(q));
  });
}

/** 預設選哪個活動：網址指定且存在就用它，否則第一個不是歷史的活動 */
export function pickEvent(events: readonly { id: string; status: string }[], requested: string | null): string | null {
  const active = events.filter((e) => e.status !== "歷史");
  if (requested && active.some((e) => e.id === requested)) return requested;
  return active[0]?.id ?? null;
}
