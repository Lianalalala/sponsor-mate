// /dev/preview 的示範資料：社團、廠商、人名全部虛構（示範社團、示範咖啡、範例文具、樣本書店、王小明、陳小華、林小美）。
// 待辦、今日摘要、廠商表格、平均分配都用真正的純函式算，跟正式畫面同一套規則；不讀資料庫、不呼叫 AI。

import type { AssignmentCard } from "@/lib/agent/assignment-tools";
import type { DraftCardData } from "@/lib/agent/cards";
import { evenSplit } from "@/lib/assignments/split";
import { buildVendorRows, type VendorInfo } from "@/lib/assignments/vendor-rows";
import { classifyRows, prepareSource } from "@/lib/import/classify";
import type { ColumnProposal } from "@/lib/import/column-map";
import type { ImportHistoryRow } from "@/lib/import/history";
import { computeTasks, taskBadge, type TaskInput } from "@/lib/tasks/compute";
import type { DraftStatus } from "@/lib/tasks/status";
import { summaryChips } from "@/lib/tasks/summary";
import { washVendorRow } from "@/lib/import/vendor-row";

import type { AnalyzedSheet, PendingGroup } from "../../(app)/import/import-client";

export const CLUB = "示範社團";

export const LEAD = { email: "wang@example.com", name: "王小明", role: "pr_lead" as const };
export const CHEN = { email: "chen@example.com", name: "陳小華", role: "member" as const };
export const LIN = { email: "lin@example.com", name: "林小美", role: "member" as const };
export const MEMBERS = [LEAD, CHEN, LIN];

export const nameOf = (email: string | null) => (email ? MEMBERS.find((m) => m.email === email)?.name ?? email : "");

export const EVENTS = [
  { id: "ev-xmas", name: "耶誕舞會", status: "招商中" },
  { id: "ev-spring", name: "春季音樂祭", status: "籌備中" },
];

function vendor(id: string, name: string, email: string, extra: Partial<VendorInfo> = {}): VendorInfo {
  return { id, name, email, phone: "", contactMethod: "", contactInfo: "", contactPerson: "", note: "", stopContact: false, ...extra };
}

export const VENDORS: VendorInfo[] = [
  vendor("V001", "示範咖啡", "hello@demo-coffee.example", {
    phone: "02-0000-0001", contactPerson: "張店長", contactMethod: "Email", contactInfo: "hello@demo-coffee.example",
    note: "【舊資料】去年贊助飲料券 50 張；回信很快，偏好寄 PDF 企劃書。",
  }),
  vendor("V002", "範例文具", "", { phone: "02-0000-0002", contactMethod: "電話", contactInfo: "02-0000-0002" }),
  vendor("V003", "樣本書店", "books@sample-bookstore.example"),
  vendor("V004", "示範烘焙", "bake@demo-bakery.example"),
  vendor("V005", "範例印刷", "print@example-print.example"),
  vendor("V006", "樣本健身房", "gym@sample-gym.example", { stopContact: true, note: "【舊資料】去年表示不再接受社團贊助邀約。" }),
  vendor("V007", "示範花店", "flower@demo-florist.example"),
  vendor("V008", "範例眼鏡", "glasses@example-optical.example"),
  vendor("V009", "樣本餐盒", "lunch@sample-bento.example"),
  vendor("V010", "示範單車", "bike@demo-cycle.example"),
  vendor("V011", "範例樂器", "", { contactMethod: "IG", contactInfo: "@example.music" }),
  vendor("V012", "樣本選物", "shop@sample-select.example"),
];

const at = (iso: string) => new Date(iso);

const ASSIGNMENTS = [
  { eventId: "ev-xmas", vendorId: "V001", assigneeEmail: LEAD.email, assignedAt: at("2026-12-08T10:00:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V002", assigneeEmail: LEAD.email, assignedAt: at("2026-12-08T10:00:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V003", assigneeEmail: CHEN.email, assignedAt: at("2026-12-08T10:05:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V004", assigneeEmail: LEAD.email, assignedAt: at("2026-12-08T10:00:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V005", assigneeEmail: CHEN.email, assignedAt: at("2026-12-09T09:00:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V007", assigneeEmail: CHEN.email, assignedAt: at("2026-12-09T09:00:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V008", assigneeEmail: CHEN.email, assignedAt: at("2026-12-09T09:00:00+08:00") },
  { eventId: "ev-xmas", vendorId: "V009", assigneeEmail: LIN.email, assignedAt: at("2026-12-09T09:30:00+08:00") },
];

const DRAFTS: { draftId: string; eventId: string; vendorId: string; status: DraftStatus; rejectNote: string | null; createdBy: string; updatedAt: Date }[] = [
  { draftId: "d1", eventId: "ev-xmas", vendorId: "V001", status: "draft", rejectNote: null, createdBy: LEAD.email, updatedAt: at("2026-12-14T16:20:00+08:00") },
  { draftId: "d3", eventId: "ev-xmas", vendorId: "V003", status: "in_review", rejectNote: null, createdBy: CHEN.email, updatedAt: at("2026-12-14T11:00:00+08:00") },
  { draftId: "d4", eventId: "ev-xmas", vendorId: "V004", status: "unknown", rejectNote: null, createdBy: LEAD.email, updatedAt: at("2026-12-13T15:40:00+08:00") },
  { draftId: "d7", eventId: "ev-xmas", vendorId: "V007", status: "draft", rejectNote: null, createdBy: CHEN.email, updatedAt: at("2026-12-12T20:10:00+08:00") },
  { draftId: "d8", eventId: "ev-xmas", vendorId: "V008", status: "rejected", rejectNote: "請補上活動日期與攤位位置", createdBy: CHEN.email, updatedAt: at("2026-12-13T09:15:00+08:00") },
  { draftId: "d9", eventId: "ev-xmas", vendorId: "V009", status: "sent", rejectNote: null, createdBy: LIN.email, updatedAt: at("2026-12-11T14:00:00+08:00") },
];

const TASK_INPUT: TaskInput = {
  events: EVENTS,
  vendors: VENDORS.map((v) => ({ id: v.id, name: v.name, stopContact: v.stopContact, hasEmail: Boolean(v.email) })),
  assignments: ASSIGNMENTS,
  drafts: DRAFTS,
  importNeedsReview: 1,
};

/** 待辦：公關長 5 類、組員 3 類（lib/tasks/compute.ts） */
export const LEAD_TASKS = computeTasks("pr_lead", LEAD.email, TASK_INPUT);
export const MEMBER_TASKS = computeTasks("member", CHEN.email, TASK_INPUT);
export const LEAD_BADGE = taskBadge(LEAD_TASKS);
/** 首頁今日摘要（lib/tasks/summary.ts） */
export const LEAD_CHIPS = summaryChips(LEAD_TASKS);

/** 廠商頁表格（lib/assignments/vendor-rows.ts），選「耶誕舞會」 */
export const VENDOR_ROWS = buildVendorRows({
  vendors: VENDORS,
  events: EVENTS,
  assignments: ASSIGNMENTS,
  drafts: DRAFTS.map((d) => ({ eventId: d.eventId, vendorId: d.vendorId, draftId: d.draftId, updatedAt: d.updatedAt, state: { status: d.status, rejectNote: d.rejectNote } })),
  eventId: "ev-xmas",
});

/** 分配確認卡：單筆（propose_assignment） */
export const SINGLE_CARD: AssignmentCard = {
  kind: "single",
  eventId: "ev-xmas",
  eventName: "耶誕舞會",
  groups: [{ assigneeEmail: CHEN.email, vendors: [{ id: "V010", name: "示範單車", current: null }, { id: "V011", name: "範例樂器", current: null }] }],
  skipped: [],
  members: MEMBERS,
};

/** 分配確認卡：平均分配方案（suggest_assignment；用 lib/assignments/split.ts 算） */
export const PLAN_CARD: AssignmentCard = (() => {
  const springVendors = VENDORS.map((v) => ({ id: v.id, name: v.name, stopContact: v.stopContact }));
  const split = evenSplit(springVendors, MEMBERS.map((m) => m.email));
  const nameById = new Map(VENDORS.map((v) => [v.id, v.name]));
  return {
    kind: "plan",
    eventId: "ev-spring",
    eventName: "春季音樂祭",
    groups: split.groups.map((g) => ({ assigneeEmail: g.assigneeEmail, vendors: g.vendorIds.map((id) => ({ id, name: nameById.get(id) ?? id, current: null })) })),
    skipped: split.excluded.map((e) => ({ id: e.id, name: e.name, reason: e.reason === "stop_contact" ? "要求停止聯絡" : "已分配" })),
    members: MEMBERS,
  };
})();

const LETTER = `張店長您好：

我們是示範社團公關部。今年 12 月 24 日將舉辦「耶誕舞會」，預計有 300 位同學參加。
去年承蒙示範咖啡贊助飲料券，活動當天反應非常熱烈，今年想再邀請您一起參與。

本次贊助方案包含攤位展示、活動手冊廣告與社群貼文曝光，詳細內容請見附件企劃書。
如果方便，想約一個時間跟您簡單說明，謝謝您撥冗閱讀。

示範社團 公關部 王小明`;

function draft(status: DraftStatus, patch: Partial<DraftCardData> = {}): DraftCardData {
  return {
    id: `preview-${status}`,
    eventId: "ev-xmas",
    eventName: "耶誕舞會",
    revision: 1,
    vendorName: "示範咖啡",
    to: ["hello@demo-coffee.example"],
    subject: "【示範社團】耶誕舞會贊助邀請",
    body: LETTER,
    attachments: ["v2"],
    approved: status === "approved",
    sendStatus: status === "sending" || status === "sent" || status === "unknown" ? status : null,
    status,
    rejectNote: null,
    mode: "send",
    ...patch,
  };
}

/** 信件卡片各狀態 */
export const DRAFT_CARDS = {
  draft: draft("draft"),
  in_review: draft("in_review", { vendorName: "樣本書店", to: ["books@sample-bookstore.example"], mode: "submit" }),
  approved: draft("approved", { vendorName: "範例印刷", to: ["print@example-print.example"] }),
  sending: draft("sending", { vendorName: "示範花店", to: ["flower@demo-florist.example"] }),
  sent: draft("sent", { vendorName: "樣本餐盒", to: ["lunch@sample-bento.example"] }),
  unknown: draft("unknown", { vendorName: "示範烘焙", to: ["bake@demo-bakery.example"] }),
};

// ---- 匯入 ----

const HEADERS = ["ft待確認", "第一次寄信", "第一次寄信 10/21", "第二次寄信10/28", "第三次寄信10/28", "廠商名稱", "聯絡方式", "回信時間待確認", "狀態", "贊助內容", "備註"];
const ROWS: string[][] = [
  ["", "V", "10/21", "", "", "示範咖啡", "hello@demo-coffee.example／02-0000-0001", "10/23", "已回覆", "飲料券 50 張", "張店長，回信很快"],
  ["", "V", "10/21", "10/28", "", "範例文具", "02-0000-0002", "", "未回覆", "", "要打電話"],
  ["V", "V", "10/21", "10/28", "10/28", "樣本書店", "books@sample-bookstore.example", "11/02", "婉拒", "", "明年再聯絡"],
];
const TARGETS: ColumnProposal["target"][] = ["封存", "舊狀態", "舊日期", "舊日期", "舊日期", "廠商名稱", "混合聯絡", "舊日期", "舊狀態", "舊活動", "備註"];

export const SHEET: AnalyzedSheet = {
  sheetName: "112 學年",
  source: "歷屆廠商名單.xlsx・112 學年",
  headers: HEADERS,
  keys: HEADERS.map((_, i) => `c${i}`),
  firstRowNumber: 2,
  rows: Array.from({ length: 132 }, (_, i) => ROWS[i % ROWS.length]),
  proposals: HEADERS.map((header, column) => ({
    column,
    header,
    samples: [...new Set(ROWS.map((r) => r[column]).filter(Boolean))].slice(0, 3),
    target: TARGETS[column],
    zone: TARGETS[column] === "封存" ? "hidden" : "A",
    contactLike: TARGETS[column] === "混合聯絡",
  })),
  aiAvailable: true,
};

/** 同一個檔案的第二個分頁：113 學年（欄位跟 112 學年一樣，合成一組） */
export const SHEET_113: AnalyzedSheet = { ...SHEET, sheetName: "113 學年", source: "歷屆廠商名單.xlsx・113 學年", rows: SHEET.rows.slice(0, 87) };
/** 範例分頁：預設不勾 */
export const SHEET_EXAMPLE: AnalyzedSheet = { ...SHEET, sheetName: "example", source: "歷屆廠商名單.xlsx・example", rows: SHEET.rows.slice(0, 2) };

/**
 * 疑似重複頁的示範組：用真正的分組規則（classifyRows）算。
 * 「合作廠商」分頁的甜點盒配上了示範設計的 Email（並排兩張表、欄位對錯的情形）→ 自成一組「Email 相同、名稱不同」，
 * 不會跟其他甜點盒、青丘烘焙串成一大組。
 */
function demoCandidates(source: string, prefix: string, rows: string[][]) {
  const prepared = prepareSource(source, ["c0", "c1"], rows);
  return prepared.rows.map((row) => ({ ...washVendorRow(row, { c0: "廠商名稱", c1: "Email" }, null), id: `${prefix}-${row.id}` }));
}
const DUP_ROWS = [
  ...demoCandidates("歷屆廠商名單.xlsx・總表", "S1", [
    ["示範設計", "service@design.example.com"],
    ["青丘烘焙", "hello@qingqiu.example.com"],
    ["青丘烘焙", "order@qingqiu.example.com"],
  ]),
  ...demoCandidates("歷屆廠商名單.xlsx・合作廠商", "S2", [
    ["甜點盒", "service@design.example.com"],
  ]),
];
export const DUP_GROUPS: PendingGroup[] = classifyRows(DUP_ROWS, []).groups.map((group) => ({
  ...group,
  rows: group.rowIds.map((id) => DUP_ROWS.find((row) => row.id === id)!),
}));

export const IMPORT_HISTORY: ImportHistoryRow[] = [
  { batchId: "b3", createdAt: "12/15 14:32", source: "歷屆廠商名單.xlsx・112 學年", requester: "王小明", rows: "396", created: "128", archived: "41", status: "import_running" },
  { batchId: "b2", createdAt: "12/10 21:05", source: "111 學年招商紀錄.csv", requester: "王小明", rows: "84", created: "37", archived: "6", status: "import_review" },
  { batchId: "b1", createdAt: "12/02 19:48", source: "公關部交接資料.xlsx・廠商總表", requester: "林小美", rows: "52", created: "52", archived: "0", status: "import_done" },
  { batchId: "b0", createdAt: "11/28 10:12", source: "—", requester: "王小明", rows: "—", created: "—", archived: "—", status: "import_released" },
];
