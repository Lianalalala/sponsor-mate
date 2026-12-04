// 公關長首頁的假資料，全部集中在這個檔案。
// 之後換成真的資料，只要讓資料來源回傳同樣的 LeadPageData。
// 廠商、人名、Email 都是虛構的，Email 一律用 example 網域。

import type { LeadPageData } from "./types.ts";

const ALL_CHECKS_PASSED = [
  { label: "收件人", passed: true },
  { label: "廠商名稱", passed: true },
  { label: "活動資訊", passed: true },
  { label: "附件版本", passed: true },
  { label: "連結", passed: true },
];

export const leadPageData: LeadPageData = {
  clubName: "示範社團",
  today: "2026-12-04",
  dailyLimit: 30,
  sentTodayConfirmed: 11,
  unassignedVendorCount: 4,

  reviews: [
    {
      id: "review-1", vendorName: "晨光飲料", activityName: "2026 迎新", mailType: "邀約",
      submittedBy: "小美", submittedAt: "2026-12-04T10:12+08:00", revision: 1,
      to: "wang@example.com（王小姐）",
      subject: "【示範社團】2026 迎新贊助合作邀請",
      attachments: ["迎新企劃書_v3.pdf"],
      body: "王小姐您好：\n\n我們是示範社團公關部，今年迎新預計有 400 位新生參加，\n想邀請晨光飲料提供飲品贊助，企劃書附在信中，\n合作方式都可以再討論。期待您的回覆，謝謝！\n\n示範社團公關部 小美",
      checks: ALL_CHECKS_PASSED,
    },
    {
      id: "review-2", vendorName: "晨曦咖啡", activityName: "耶誕舞會", mailType: "邀約",
      submittedBy: "小美", submittedAt: "2026-12-04T11:05+08:00", revision: 2,
      note: "依你的留言把附件換成 v3",
      to: "lin@example.com（林小姐）",
      subject: "【示範社團】耶誕舞會贊助合作邀請",
      attachments: ["耶誕舞會企劃書_v3.pdf"],
      body: "林小姐您好：\n\n我們是示範社團公關部，耶誕舞會預計在 12 月下旬舉辦，\n想邀請晨曦咖啡成為活動的飲品贊助夥伴，企劃書附在信中。\n期待您的回覆，謝謝！\n\n示範社團公關部 小美",
      checks: ALL_CHECKS_PASSED,
    },
  ],

  unknownSends: [
    {
      id: "attempt-1", vendorName: "青禾便當", mailType: "催信", sender: "小美",
      to: "chen@example.com（陳先生）",
      subject: "Re：【示範社團】2026 迎新贊助合作邀請",
      sentAt: "2026-12-04T09:40+08:00",
      messageIdHeader: "sm-20261204-0940-qh@sponsor-mate.example",
    },
  ],

  proposals: [
    {
      id: "proposal-1", proposedBy: "阿哲", activityName: "耶誕舞會",
      proposed: { name: "日安烘焙", email: "hello@rian.example", contactName: "張小姐" },
      existing: { name: "日安麵包坊", email: "service@rian.example", contactName: "李先生", history: "2024 耶誕舞會・已同意合作" },
    },
  ],

  suggestions: [
    {
      id: "sugg-1", date: "2026-12-04",
      title: "耶誕舞會還有 4 家廠商沒分配", detail: "贊助確認截止 12/18，建議這週分完",
      link: { href: "/vendors", label: "去分配" },
    },
    {
      id: "sugg-2", date: "2026-12-04",
      title: "阿哲有 2 家可以催信，超過 10 天沒動作", detail: "2026 迎新・可以提醒他，或改派給別人",
      link: { href: "/progress", label: "看組員進度" },
    },
  ],

  timeline: [
    { id: "tl-1", date: "2026-12-04", kind: "own_task", title: "確認耶誕舞會企劃書 v3 定稿" },
    { id: "tl-2", date: "2026-12-05", kind: "member_deadline", title: "小美：補登山嵐文具回覆" },
    { id: "tl-3", date: "2026-12-08", kind: "followup_plan", title: "2026 迎新 3 家可以催信" },
    { id: "tl-4", date: "2026-12-09", kind: "own_task", title: "跟指導老師回報贊助進度" },
    { id: "tl-5", date: "2026-12-15", kind: "assigned", title: "小美：迎新飲料類完成初次聯絡" },
    { id: "tl-6", date: "2026-12-18", kind: "activity_date", title: "耶誕舞會贊助確認截止", note: "活動日 12/24" },
    // 超過兩週，不會出現在「接下來兩週」
    { id: "tl-7", date: "2026-12-24", kind: "activity_date", title: "耶誕舞會活動日" },
  ],
};
