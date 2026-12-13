// 組員頁的顯示用小工具：日期標示、待辦排序、活動分組。
// 都是純函式（不碰資料庫、不呼叫 AI），可以直接用 npm test 測。

import type { Activity, Assignment, Todo, Vendor } from "./types.ts";

const WEEKDAY = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];

function parseDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

export interface TodoDateLabel {
  /** 大字：今天／已過期／12/5 */
  main: string;
  /** 小字：日期或星期 */
  sub: string;
  /** 今天或已過期，用紅字提醒 */
  urgent: boolean;
}

/** 待辦的日期標示。日期都是台北時間的 YYYY-MM-DD。 */
export function todoDateLabel(date: string, today: string): TodoDateLabel {
  const d = parseDate(date);
  const md = `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  const diff = daysBetween(today, date);
  if (diff === 0) return { main: "今天", sub: md, urgent: true };
  if (diff < 0) return { main: "已過期", sub: md, urgent: true };
  return { main: md, sub: WEEKDAY[d.getUTCDay()], urgent: false };
}

/** 待辦依日期排序（早的在前）；同一天維持原本順序。 */
export function sortTodos(todos: readonly Todo[]): Todo[] {
  return todos
    .map((todo, index) => ({ todo, index }))
    .sort((a, b) => a.todo.date.localeCompare(b.todo.date) || a.index - b.index)
    .map(({ todo }) => todo);
}

export interface AssignmentRow extends Assignment {
  vendor: Vendor;
}

export interface ActivityGroup {
  activity: Activity;
  rows: AssignmentRow[];
  /** 已聯絡過（次數 > 0）的廠商數 */
  contactedCount: number;
}

/** 把負責的廠商依活動分區，活動順序照 activities。沒有負責廠商的活動不顯示。 */
export function groupByActivity(
  activities: readonly Activity[],
  vendors: readonly Vendor[],
  assignments: readonly Assignment[],
): ActivityGroup[] {
  const vendorById = new Map(vendors.map((v) => [v.id, v]));
  return activities
    .map((activity) => {
      const rows = assignments
        .filter((a) => a.activityId === activity.id)
        .flatMap((a) => {
          const vendor = vendorById.get(a.vendorId);
          return vendor ? [{ ...a, vendor }] : [];
        });
      return { activity, rows, contactedCount: rows.filter((r) => r.contactCount > 0).length };
    })
    .filter((group) => group.rows.length > 0);
}
