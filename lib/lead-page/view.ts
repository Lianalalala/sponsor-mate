// 公關長首頁的計算：數字列、待處理清單（含排序）、接下來兩週。
// 都是純函式，可計算的規則用程式處理，不交給 AI（AGENTS.md）。

import {
  PENDING_PRIORITY, TIMELINE_LABEL,
  type LeadPageData, type PendingKind, type TimelineItem,
} from "./types.ts";

/** 兩週 = 今天之後 14 天內（不含今天；今天的在待處理） */
export const UPCOMING_DAYS = 14;

function dayNumber(date: string): number {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** 顯示時間：今天的寫「今天 10:12」，其他寫「12/3 21:40」。時間字串都是 +08:00。 */
export function formatTime(iso: string, today: string): string {
  const date = iso.slice(0, 10);
  const hm = iso.slice(11, 16);
  if (date === today) return `今天 ${hm}`;
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d} ${hm}`;
}

export interface Stats {
  reviews: number;
  unknown: number;
  proposals: number;
  /** 今日已寄：確定寄出＋結果不明（D-033：確認前先占額度） */
  sentToday: number;
  dailyLimit: number;
  unassignedVendors: number;
}

/**
 * resolved：畫面上已處理掉的 id。
 * sentAdded：這次在畫面上新增的「確定寄出」封數（核准寄出、確認結果不明的信已寄出）。
 */
export function computeStats(data: LeadPageData, resolved: ReadonlySet<string> = new Set(), sentAdded = 0): Stats {
  const openUnknownToday = data.unknownSends.filter((u) => !resolved.has(u.id) && u.sentAt.startsWith(data.today)).length;
  return {
    reviews: data.reviews.filter((r) => !resolved.has(r.id)).length,
    unknown: data.unknownSends.filter((u) => !resolved.has(u.id)).length,
    proposals: data.proposals.filter((p) => !resolved.has(p.id)).length,
    sentToday: data.sentTodayConfirmed + sentAdded + openUnknownToday,
    dailyLimit: data.dailyLimit,
    unassignedVendors: data.unassignedVendorCount,
  };
}

/** 待處理清單每一列的動作：開小幫手卡片、帶去別頁、或直接標記完成 */
export type PendingAction =
  | { type: "card"; label: string }
  | { type: "link"; label: string; href: string }
  | { type: "complete"; label: string };

export interface PendingRow {
  /** 對應資料的 id（審核、寄送作業、提案、建議或時間軸項目） */
  id: string;
  kind: PendingKind;
  title: string;
  detail: string;
  /** 詳細那行要不要用紅字（例如今天截止） */
  urgentDetail?: boolean;
  /** 同類型內的排序依據（ISO 時間或日期） */
  at: string;
  action: PendingAction;
}

function timelineToPending(item: TimelineItem, today: string): PendingRow {
  const [, m, d] = item.date.split("-").map(Number);
  const due = item.date === today ? "今天截止" : `${m}/${d} 已過期`;
  if (item.kind === "own_task") {
    return { id: item.id, kind: "own_task", title: item.title, detail: due, urgentDetail: true, at: item.date, action: { type: "complete", label: "標記完成" } };
  }
  // 其他到期的事（組員期限、預計催信、指派、活動日期）當作系統提醒
  return {
    id: item.id, kind: "suggestion", title: item.title,
    detail: `${TIMELINE_LABEL[item.kind]}・${due}`, urgentDetail: true, at: item.date,
    action: { type: "link", label: "看組員進度", href: "/progress" },
  };
}

/**
 * 待處理：五種混成一條清單，依 PENDING_PRIORITY（暫定）排序，同類型時間早的在前。
 * resolved：畫面上已經處理掉的 id（送出、確認、標記完成後不再顯示）。
 */
export function buildPendingList(data: LeadPageData, resolved: ReadonlySet<string> = new Set()): PendingRow[] {
  const { today } = data;
  const rows: PendingRow[] = [
    ...data.unknownSends.map((u): PendingRow => ({
      id: u.id, kind: "unknown", at: u.sentAt,
      title: `${u.vendorName}的${u.mailType}，寄送結果不明`,
      detail: `${u.sender}・${formatTime(u.sentAt, today)} 送出・先占 1 封額度`,
      action: { type: "card", label: "確認結果" },
    })),
    ...data.reviews.map((r): PendingRow => ({
      id: r.id, kind: "review", at: r.submittedAt,
      title: `${r.vendorName}・${r.activityName}${r.mailType}${r.revision > 1 ? "（修改後重送）" : ""}`,
      detail: r.note ? `${r.submittedBy}・${r.note}` : `${r.submittedBy}送審・${formatTime(r.submittedAt, today)}`,
      action: { type: "card", label: "審核" },
    })),
    ...data.proposals.map((p): PendingRow => ({
      id: p.id, kind: "proposal", at: p.id,
      title: `${p.proposedBy}提案新增：${p.proposed.name}`,
      detail: p.existing ? `${p.activityName}・疑似和既有的「${p.existing.name}」重複` : p.activityName,
      action: { type: "card", label: "確認" },
    })),
    ...data.suggestions.map((s): PendingRow => ({
      id: s.id, kind: "suggestion", at: s.date, title: s.title, detail: s.detail,
      action: { type: "link", label: s.link.label, href: s.link.href },
    })),
    ...data.timeline.filter((t) => dayNumber(t.date) <= dayNumber(today)).map((t) => timelineToPending(t, today)),
  ];

  return rows
    .filter((row) => !resolved.has(row.id))
    .map((row, index) => ({ row, index }))
    .sort((a, b) =>
      PENDING_PRIORITY.indexOf(a.row.kind) - PENDING_PRIORITY.indexOf(b.row.kind) ||
      a.row.at.localeCompare(b.row.at) ||
      a.index - b.index,
    )
    .map(({ row }) => row);
}

/** 接下來兩週：今天之後、UPCOMING_DAYS 天內的事，依日期排序。今天和之前的在待處理。 */
export function upcomingTimeline(timeline: readonly TimelineItem[], today: string, resolved: ReadonlySet<string> = new Set()): TimelineItem[] {
  const start = dayNumber(today);
  return timeline
    .filter((t) => !resolved.has(t.id))
    .filter((t) => {
      const diff = dayNumber(t.date) - start;
      return diff > 0 && diff <= UPCOMING_DAYS;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
