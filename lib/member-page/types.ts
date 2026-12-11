// 組員頁面（D-034）用的資料型別。
// 目前只給假資料用（mock-data.ts）；之後接 Neon／社團 Drive 時，
// 讓資料存取層回傳同樣形狀的資料，畫面就不用改。

/** 四種動作：按鈕和打字都對應到這四個（D-034「按鈕與打字走同一套功能」）。 */
export type ActionKind = "followup" | "revise" | "reply" | "invite";

export const ACTION_LABEL: Record<ActionKind, string> = {
  followup: "催信",
  revise: "修改草稿",
  reply: "補登回覆",
  invite: "起草邀約",
};

/** ③往來紀錄的聯絡狀態選項（D-024）。 */
export type ContactStatus =
  | "未聯絡"
  | "已寄出・尚未回覆"
  | "已回覆・待處理"
  | "洽談中"
  | "已同意合作"
  | "已拒絕"
  | "待確認";

export interface Activity {
  id: string;
  name: string;
}

export interface Vendor {
  id: string;
  name: string;
  /** 窗口稱呼，例如「陳先生」 */
  contactName: string;
  email: string;
}

/** 廠商 × 活動，一列對應③往來紀錄裡「負責組員」是自己的那一列。 */
export interface Assignment {
  vendorId: string;
  activityId: string;
  status: ContactStatus;
  /** 已聯絡次數（系統寄信＋人工補登，D-024） */
  contactCount: number;
  /** 距上次寄信天數；沒寄過是 null */
  daysSinceLastSent: number | null;
  /** 下一步按鈕；null 代表目前沒有要做的事，顯示 nextStepNote */
  nextStep: ActionKind | null;
  nextStepNote?: string;
}

export type TodoSource = "system" | "lead";

export const TODO_SOURCE_LABEL: Record<TodoSource, string> = {
  system: "系統建議",
  lead: "公關長指派",
};

export interface Todo {
  id: string;
  /** YYYY-MM-DD（台北時間） */
  date: string;
  source: TodoSource;
  title: string;
  detail: string;
  action: ActionKind;
  vendorId: string;
  activityId: string;
}

export interface PreSendCheck {
  label: string;
  passed: boolean;
  note?: string;
}

export interface MailDraft {
  vendorId: string;
  activityId: string;
  kind: Exclude<ActionKind, "reply">;
  to: string;
  subject: string;
  attachments: string[];
  body: string;
  checks: PreSendCheck[];
  /** 公關長退回時的留言（修改草稿用） */
  leadComment?: string;
}

export interface MemberPageData {
  clubName: string;
  /** 假資料裡的「今天」，讓日期標示不會隨真實日期跑掉 */
  today: string;
  /** 公關長總開關：組員能不能自己寄信（D-034，預設關） */
  memberCanSend: boolean;
  activities: Activity[];
  vendors: Vendor[];
  assignments: Assignment[];
  todos: Todo[];
  drafts: MailDraft[];
}
