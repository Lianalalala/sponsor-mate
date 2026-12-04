// 公關長首頁（D-034）用的資料型別。目前只給假資料用（mock-data.ts）；
// 之後接 Neon（D-032 草稿／審核、D-033 寄送作業）時，讓資料來源回傳同樣形狀即可。

import type { PreSendCheck } from "../member-page/types.ts";

/** 待處理清單的五種類型 */
export type PendingKind = "unknown" | "review" | "proposal" | "suggestion" | "own_task";

export const PENDING_LABEL: Record<PendingKind, string> = {
  unknown: "結果不明",
  review: "待審",
  proposal: "新廠商",
  suggestion: "系統建議",
  own_task: "我建的",
};

/**
 * 緊急度排序（暫定，D-034 待定事項「下一件待辦的排序規則」定案後改這裡）。
 * 越前面越緊急；同類型再依時間排。
 */
export const PENDING_PRIORITY: readonly PendingKind[] = ["unknown", "review", "proposal", "suggestion", "own_task"];

/** 組員送審、等公關長逐封審核的信（D-032 的 mail_draft 待審版本） */
export interface ReviewItem {
  id: string;
  vendorName: string;
  activityName: string;
  /** 例如「邀約」「催信」 */
  mailType: string;
  submittedBy: string;
  /** ISO 時間，含 +08:00 */
  submittedAt: string;
  /** 第幾版；大於 1 代表退回修改後重送 */
  revision: number;
  /** 組員送審時的說明 */
  note?: string;
  to: string;
  subject: string;
  attachments: string[];
  body: string;
  checks: PreSendCheck[];
}

/** 寄送結果不明的寄送作業（D-033 mail_send_attempt，status = unknown） */
export interface UnknownSend {
  id: string;
  vendorName: string;
  mailType: string;
  sender: string;
  to: string;
  subject: string;
  /** 送出時間，ISO，含 +08:00 */
  sentAt: string;
  /** 寄信時自己產生的 Message-ID（不含角括號），讓公關長在 Gmail 搜尋 */
  messageIdHeader: string;
}

export interface VendorFields {
  name: string;
  email: string;
  contactName: string;
}

/** 組員提案的新廠商（D-034：公關長確認後才寫進①） */
export interface VendorProposal {
  id: string;
  proposedBy: string;
  activityName: string;
  proposed: VendorFields;
  /** 疑似重複的既有廠商（D-023）；沒有就是 undefined */
  existing?: VendorFields & { history: string };
}

/** 系統建議：只帶去別頁處理 */
export interface Suggestion {
  id: string;
  date: string;
  title: string;
  detail: string;
  link: { href: string; label: string };
}

/** 時間軸上的事。到了當天（date <= today）會移到待處理。 */
export type TimelineKind = "member_deadline" | "followup_plan" | "own_task" | "assigned" | "activity_date";

export const TIMELINE_LABEL: Record<TimelineKind, string> = {
  member_deadline: "組員期限",
  followup_plan: "預計催信",
  own_task: "我建的",
  assigned: "我指派的",
  activity_date: "活動日期",
};

export interface TimelineItem {
  id: string;
  /** YYYY-MM-DD（台北時間） */
  date: string;
  kind: TimelineKind;
  title: string;
  note?: string;
}

export interface LeadPageData {
  clubName: string;
  /** 假資料裡的「今天」 */
  today: string;
  /** 每社團每日寄信上限（企劃書：30 封） */
  dailyLimit: number;
  /** 今天確定寄出（sent）的封數，不含結果不明 */
  sentTodayConfirmed: number;
  /** 還沒分配組員的廠商數（③負責組員空白） */
  unassignedVendorCount: number;
  reviews: ReviewItem[];
  unknownSends: UnknownSend[];
  proposals: VendorProposal[];
  suggestions: Suggestion[];
  timeline: TimelineItem[];
}
