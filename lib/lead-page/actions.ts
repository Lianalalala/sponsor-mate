// 公關長小幫手的動作：按待處理的按鈕、或在小幫手打字，最後都走 openPendingCard，
// 回傳「要在對話裡出現什麼」。這裡只決定畫面，不寄信、不存檔、不呼叫 AI。
// 寄出一律要公關長在卡片上按「核准並寄出」（AGENTS.md 核心原則），小幫手不能自己寄。

import { compareVendors } from "./proposal.ts";
import { extractTask, formatTaskDate, parseTaskDate } from "./task-date.ts";
import type { LeadPageData, UnknownSend } from "./types.ts";
import { buildPendingList, formatTime } from "./view.ts";

export type LeadCard =
  | { type: "review"; reviewId: string }
  | { type: "unknown"; attemptId: string }
  | { type: "proposal"; proposalId: string }
  /** 任務草稿：按「儲存任務」前不算建立 */
  | { type: "task"; title: string; date: string | null };

export interface LeadTurn {
  userText: string;
  assistantText: string;
  card: LeadCard | null;
  /** 這張卡片對應的待處理 id（處理完會加進 resolved） */
  pendingId?: string;
}

/** Gmail 搜尋字串：用寄信時自己產生的 Message-ID 找那封信（D-033） */
export function gmailSearchFor(send: Pick<UnknownSend, "messageIdHeader">): string {
  return `rfc822msgid:${send.messageIdHeader}`;
}

/**
 * 依待處理的 id 開卡片。按鈕和打字都呼叫這一個。
 * 已處理過的、或還沒做卡片的類型，只回一句說明。
 */
export function openPendingCard(data: LeadPageData, id: string, resolved: ReadonlySet<string> = new Set()): LeadTurn {
  const review = data.reviews.find((r) => r.id === id);
  const unknown = data.unknownSends.find((u) => u.id === id);
  const proposal = data.proposals.find((p) => p.id === id);

  if (resolved.has(id)) {
    const name = review?.vendorName ?? unknown?.vendorName ?? proposal?.proposed.name ?? "這件";
    return { userText: name, assistantText: `${name}這件已經處理過了。`, card: null };
  }

  if (review) {
    const revised = review.revision > 1 ? `這是第 ${review.revision} 版（退回後重送）。` : "";
    return {
      userText: `審核・${review.vendorName}${review.mailType}`,
      assistantText: `這是${review.submittedBy}送審的${review.vendorName}${review.mailType}信。${revised}寄前檢核的結果在卡片下方；確認沒問題再按「核准並寄出」，要修改就退回並留言給${review.submittedBy}。`,
      card: { type: "review", reviewId: review.id },
      pendingId: review.id,
    };
  }

  if (unknown) {
    return {
      userText: `確認結果・${unknown.vendorName}${unknown.mailType}`,
      assistantText: `${unknown.sender}在 ${formatTime(unknown.sentAt, data.today)} 寄的${unknown.vendorName}${unknown.mailType}，系統沒收到 Gmail 的回應，不知道有沒有寄出。\n請複製下面的搜尋字串，到寄出這封信的 Gmail 帳號搜尋（包含寄件備份）：找得到就是已寄出，找不到才是沒寄出。確認前這封先占 1 封今日額度，系統不會自動重寄。`,
      card: { type: "unknown", attemptId: unknown.id },
      pendingId: unknown.id,
    };
  }

  if (proposal) {
    const { existing } = proposal;
    let note = "沒有找到疑似重複的既有廠商，確認資料沒問題就可以新增。";
    if (existing) {
      const match = compareVendors(proposal.proposed, existing);
      const reasons = [match.sameEmailDomain && "Email 網域相同", match.similarName && "名稱相似"].filter(Boolean).join("、");
      note = `這家和既有的「${existing.name}」可能是同一家${reasons ? `（${reasons}）` : ""}，已經用橘色標出來。系統不會自動合併，請你判斷：是同一家就併入既有，不是就確認新增。`;
    }
    return {
      userText: `確認新廠商・${proposal.proposed.name}`,
      assistantText: `${proposal.proposedBy}提案在「${proposal.activityName}」新增「${proposal.proposed.name}」。${note}`,
      card: { type: "proposal", proposalId: proposal.id },
      pendingId: proposal.id,
    };
  }

  return { userText: id, assistantText: "找不到這件待處理。", card: null };
}

/** 下一件要開卡片的待處理（依待處理清單的排序） */
export function nextCardId(data: LeadPageData, resolved: ReadonlySet<string>): string | undefined {
  return buildPendingList(data, resolved).find((row) => row.action.type === "card")?.id;
}

/** 新增任務：日期由程式算（task-date.ts），整理成任務卡，按「儲存任務」才建立 */
export function startTask(data: LeadPageData, text: string): LeadTurn {
  const task = extractTask(text, data.today);
  let assistantText: string;
  if (task.title && task.date) {
    assistantText = `我整理成這個任務，日期是 ${formatTaskDate(task.date)}。沒問題就按「儲存任務」。`;
  } else if (task.title) {
    assistantText = "我整理成這個任務，但沒看懂日期，請在卡片上選一天再儲存。";
  } else {
    assistantText = "要新增什麼任務？可以直接填卡片，或打一句話，例如：下週三提醒我跟指導老師回報進度。";
  }
  return { userText: text.trim(), assistantText, card: { type: "task", title: task.title, date: task.date } };
}

export const LEAD_HELP_TEXT =
  "可以這樣說：\n・審核 晨光飲料\n・結果不明\n・新廠商\n・下一件\n・下週三提醒我跟指導老師回報進度";

/** 打字：找出對應的待處理 id，再交給 openPendingCard（和按鈕同一條路） */
export function respondToLeadText(data: LeadPageData, text: string, resolved: ReadonlySet<string> = new Set()): LeadTurn {
  const t = text.trim();
  const open = (id: string | undefined, none: string): LeadTurn =>
    id ? { ...openPendingCard(data, id, resolved), userText: t } : { userText: t, assistantText: none, card: null };

  const openReviews = data.reviews.filter((r) => !resolved.has(r.id));
  const openUnknown = data.unknownSends.filter((u) => !resolved.has(u.id));
  const openProposals = data.proposals.filter((p) => !resolved.has(p.id));

  // 有提到廠商名稱就直接找那一件（先找結果不明，再找待審）
  const byVendor =
    openUnknown.find((u) => t.includes(u.vendorName)) ??
    openReviews.find((r) => t.includes(r.vendorName)) ??
    openProposals.find((p) => t.includes(p.proposed.name));

  if (/結果不明|確認結果/.test(t)) {
    const target = openUnknown.find((u) => t.includes(u.vendorName)) ?? openUnknown[0];
    return open(target?.id, "目前沒有結果不明的寄信。");
  }
  if (/審核|待審/.test(t)) {
    const target = openReviews.find((r) => t.includes(r.vendorName)) ?? openReviews[0];
    return open(target?.id, "目前沒有待審的信。");
  }
  if (/下一件|下一個|繼續/.test(t)) {
    return open(nextCardId(data, resolved), "需要確認的事都處理完了！");
  }
  if (/新廠商|提案/.test(t)) {
    const target = openProposals.find((p) => t.includes(p.proposed.name)) ?? openProposals[0];
    return open(target?.id, "目前沒有新廠商提案。");
  }
  if (byVendor) return open(byVendor.id, "");
  // 新增任務：有提到任務、提醒，或句子裡有日期
  if (/任務|提醒|記得|待辦/.test(t) || parseTaskDate(t, data.today)) return startTask(data, t);

  return { userText: t, assistantText: LEAD_HELP_TEXT, card: null };
}
