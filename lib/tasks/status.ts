// 草稿與「廠商×活動」的狀態（M7／M8／M9）。純函式：狀態由資料算出來，不交給 AI。
// 狀態名稱就是 components/ui/status-chip.tsx 的 STATUS key，整個 App 同一個狀態同一個顏色。

export type SendStatus = "sending" | "sent" | "failed" | "unknown";

export type DraftStatus = "draft" | "in_review" | "rejected" | "approved" | "sending" | "sent" | "unknown" | "failed";

export type VendorEventStatus = "unassigned" | "assigned" | DraftStatus;

/**
 * 信件卡片變成這些狀態時，待辦件數（側邊欄徽章）、「完成設定」清單可能跟著變，畫面要重新讀一次（12/16 G3）。
 * 待辦頁、首頁 Agent 的信件卡片共用。
 */
export const TASK_CHANGING_STATUSES: readonly DraftStatus[] = ["sent", "unknown", "in_review", "rejected", "sending"];

export interface ReviewFact {
  action: "submit" | "approve" | "reject" | "invalidate";
  revision: number;
  note: string | null;
  at: Date;
}

export interface DraftFacts {
  currentRevision: number;
  approvedRevision: number | null;
  /** 最新一次寄送作業的狀態；沒寄過是 null */
  sendStatus: SendStatus | null;
  /** 這封草稿所有審核事件（不用先排序） */
  reviews: readonly ReviewFact[];
}

export interface DraftState {
  status: DraftStatus;
  /** 退回的原因（公關長寫的一句話） */
  rejectNote: string | null;
}

/**
 * 規則（依序）：
 *   1. 寄出、寄送中、寄送結果待確認 → 照寄送狀態
 *   2. 目前版本已核准 → 已核准（上次寄送失敗則是寄送失敗）
 *   3. 最後一個送審／退回事件是退回 → 已退回（改過內容也維持，直到重新送審）
 *   4. 最後一個是送審、而且送的就是目前版本 → 已送審
 *   5. 其他（新草稿、送審後又改過）→ 草稿待確認
 */
export function draftState(facts: DraftFacts): DraftState {
  if (facts.sendStatus === "sent" || facts.sendStatus === "sending" || facts.sendStatus === "unknown") {
    return { status: facts.sendStatus, rejectNote: null };
  }
  if (facts.approvedRevision !== null && facts.approvedRevision === facts.currentRevision) {
    return { status: facts.sendStatus === "failed" ? "failed" : "approved", rejectNote: null };
  }
  const flow = [...facts.reviews]
    .filter((r) => r.action === "submit" || r.action === "reject")
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const last = flow.at(-1);
  if (last?.action === "reject") return { status: "rejected", rejectNote: last.note };
  if (last?.action === "submit" && last.revision === facts.currentRevision) return { status: "in_review", rejectNote: null };
  return { status: "draft", rejectNote: null };
}

/** 廠商在某個活動的狀態：有草稿看草稿；沒有草稿看有沒有分配 */
export function vendorEventStatus(assignee: string | null, draft: DraftStatus | null): VendorEventStatus {
  if (draft) return draft;
  return assignee ? "assigned" : "unassigned";
}

/** 寄出後（或寄送中、結果待確認）這家廠商就不用再寫信（催信這次不做） */
export const DONE_STATUSES: readonly VendorEventStatus[] = ["sent", "sending", "unknown"];
