// 組員頁面的假資料，全部集中在這個檔案。
// 之後換成真的資料，只要讓資料來源回傳同樣的 MemberPageData。
// 廠商、窗口、Email 都是虛構的，Email 一律用 example.com。

import type { MemberPageData } from "./types.ts";

/**
 * 公關長的「開放組員寄信」總開關（D-034，預設關）。
 * false：組員只能「送公關長審核」；true：組員可以「核准並寄出」。
 * 之後改成讀社團設定。
 */
export const MEMBER_CAN_SEND = false;

const ALL_CHECKS_PASSED = [
  { label: "收件人", passed: true },
  { label: "廠商名稱", passed: true },
  { label: "活動資訊", passed: true },
  { label: "附件版本", passed: true },
  { label: "連結", passed: true },
];

export const memberPageData: MemberPageData = {
  clubName: "示範社團",
  today: "2026-12-04",
  memberCanSend: MEMBER_CAN_SEND,

  activities: [
    { id: "act-welcome-2026", name: "2026 迎新" },
    { id: "act-xmas-ball", name: "耶誕舞會" },
  ],

  vendors: [
    { id: "v-morning-drink", name: "晨光飲料", contactName: "王小姐", email: "wang@example.com" },
    { id: "v-qinghe-bento", name: "青禾便當", contactName: "陳先生", email: "chen@example.com" },
    { id: "v-shanlan", name: "山嵐文具", contactName: "李小姐", email: "lee@example.com" },
    { id: "v-dawn-cafe", name: "晨曦咖啡", contactName: "林小姐", email: "lin@example.com" },
    { id: "v-wood-books", name: "木與森書店", contactName: "張先生", email: "chang@example.com" },
  ],

  assignments: [
    { vendorId: "v-morning-drink", activityId: "act-welcome-2026", status: "未聯絡", contactCount: 0, daysSinceLastSent: null, nextStep: "invite" },
    { vendorId: "v-qinghe-bento", activityId: "act-welcome-2026", status: "已寄出・尚未回覆", contactCount: 2, daysSinceLastSent: 8, nextStep: "followup" },
    { vendorId: "v-shanlan", activityId: "act-welcome-2026", status: "已回覆・待處理", contactCount: 1, daysSinceLastSent: 5, nextStep: "reply" },
    { vendorId: "v-dawn-cafe", activityId: "act-xmas-ball", status: "未聯絡", contactCount: 0, daysSinceLastSent: null, nextStep: "revise" },
    { vendorId: "v-wood-books", activityId: "act-xmas-ball", status: "洽談中", contactCount: 3, daysSinceLastSent: 2, nextStep: null, nextStepNote: "等對方回覆" },
  ],

  todos: [
    {
      id: "todo-1", date: "2026-12-04", source: "system", action: "followup",
      vendorId: "v-qinghe-bento", activityId: "act-welcome-2026",
      title: "可以催信：青禾便當", detail: "2026 迎新・已寄 2 次，距上次寄信 8 天",
    },
    {
      id: "todo-2", date: "2026-12-04", source: "system", action: "revise",
      vendorId: "v-dawn-cafe", activityId: "act-xmas-ball",
      title: "草稿被退回：晨曦咖啡", detail: "耶誕舞會・公關長留言：企劃書附件請換成 v3",
    },
    {
      id: "todo-3", date: "2026-12-05", source: "system", action: "reply",
      vendorId: "v-shanlan", activityId: "act-welcome-2026",
      title: "補登回覆：山嵐文具", detail: "2026 迎新・對方在 LINE 回覆了，還沒記進系統",
    },
    {
      id: "todo-4", date: "2026-12-15", source: "lead", action: "invite",
      vendorId: "v-morning-drink", activityId: "act-welcome-2026",
      title: "迎新飲料類廠商都完成初次聯絡", detail: "還差 1 家：晨光飲料",
    },
  ],

  drafts: [
    {
      vendorId: "v-qinghe-bento", activityId: "act-welcome-2026", kind: "followup",
      to: "chen@example.com（陳先生）",
      subject: "Re：【示範社團】2026 迎新贊助合作邀請",
      attachments: ["迎新企劃書_v3.pdf"],
      body: "陳先生您好：\n\n上週寄給您的迎新企劃書，不知道是否有機會看過？\n今年迎新預計有 400 位新生參加，很希望能和青禾便當合作。\n如果方便，想約個時間跟您簡單說明，謝謝！\n\n示範社團公關部 小美",
      checks: ALL_CHECKS_PASSED,
    },
    {
      vendorId: "v-dawn-cafe", activityId: "act-xmas-ball", kind: "revise",
      to: "lin@example.com（林小姐）",
      subject: "【示範社團】耶誕舞會贊助合作邀請",
      attachments: ["耶誕舞會企劃書_v3.pdf"],
      body: "林小姐您好：\n\n我們是示範社團公關部，耶誕舞會預計在 12 月下旬舉辦，\n想邀請晨曦咖啡成為活動的飲品贊助夥伴，企劃書附在信中。\n期待您的回覆，謝謝！\n\n示範社團公關部 小美",
      checks: ALL_CHECKS_PASSED,
      leadComment: "企劃書附件請換成 v3",
    },
    {
      vendorId: "v-morning-drink", activityId: "act-welcome-2026", kind: "invite",
      to: "wang@example.com（王小姐）",
      subject: "【示範社團】2026 迎新贊助合作邀請",
      attachments: ["迎新企劃書_v3.pdf"],
      body: "王小姐您好：\n\n我們是示範社團公關部，今年迎新預計有 400 位新生參加，\n想邀請晨光飲料提供飲品贊助，企劃書附在信中，\n合作方式都可以再討論。期待您的回覆，謝謝！\n\n示範社團公關部 小美",
      checks: ALL_CHECKS_PASSED,
    },
  ],
};
