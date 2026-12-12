// 從 Neon 的 mail_review_event 組回蘇的 MailReview（approved 才組得出來）。純函式。
//
// 目前的核准流程（lib/mail-drafts/store.ts approveDraft）只寫 approve 事件、沒有 submit；
// 沒有 submit 時，送審人與送審時間就用核准那一筆（公關長自己生成、自己核准）。

import type { ApprovedMailReview, ReviewDraft } from "../mail-review/types.ts";

export interface ReviewEventRow {
  readonly action: "submit" | "approve" | "reject" | "invalidate";
  readonly actor: string | null;
  readonly createdAt: Date;
}

/**
 * events 必須是「這封草稿目前版本＋同一個指紋」的事件，依時間排序。
 * 最後一個 approve 之後若還有 reject／invalidate，就不算核准。
 */
export function approvedReviewFrom(draft: ReviewDraft, events: readonly ReviewEventRow[]): ApprovedMailReview | null {
  let approveIndex = -1;
  events.forEach((event, index) => { if (event.action === "approve") approveIndex = index; });
  if (approveIndex < 0) return null;
  const approve = events[approveIndex];
  if (!approve.actor || events.slice(approveIndex + 1).some((e) => e.action === "reject" || e.action === "invalidate")) return null;

  const submit = events.slice(0, approveIndex).filter((e) => e.action === "submit" && e.actor).at(-1) ?? approve;
  return Object.freeze({
    status: "approved",
    snapshot: draft,
    submission: Object.freeze({ submittedBy: submit.actor!, submittedAt: submit.createdAt.toISOString() }),
    approval: Object.freeze({ reviewerId: approve.actor, approvedAt: approve.createdAt.toISOString(), draftRevision: draft.revision }),
  });
}
