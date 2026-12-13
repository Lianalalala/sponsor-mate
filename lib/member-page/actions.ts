// 組員頁的動作函式（D-034）：左邊的按鈕和小幫手的打字都走這裡，不各寫一套。
//
// 目前只產生畫面要顯示的內容（小幫手說的話＋要出現的卡片），
// 不呼叫 Gmail、Neon 或 AI。之後接真的功能時，換掉這裡的資料來源即可，畫面不用改。

import { sortTodos } from "./view.ts";
import { ACTION_LABEL, type ActionKind, type MailDraft, type MemberPageData, type Todo } from "./types.ts";

export type AssistantCard =
  | { type: "mail"; draft: MailDraft }
  | { type: "reply"; vendorId: string; activityId: string; vendorName: string };

/** 一次動作的結果：使用者那邊顯示什麼、小幫手回什麼、要不要出現卡片。 */
export interface AssistantTurn {
  userText: string;
  assistantText: string;
  card: AssistantCard | null;
  /** 這個動作對應到哪一件待辦（送出後要標完成）；沒有就是 undefined */
  todoId?: string;
}

interface Context {
  vendorName: string;
  activityName: string;
  contactCount: number;
  daysSinceLastSent: number | null;
  todoId?: string;
}

function contextFor(data: MemberPageData, kind: ActionKind, vendorId: string, activityId: string): Context {
  const vendor = data.vendors.find((v) => v.id === vendorId);
  const activity = data.activities.find((a) => a.id === activityId);
  const assignment = data.assignments.find((a) => a.vendorId === vendorId && a.activityId === activityId);
  return {
    vendorName: vendor?.name ?? "（找不到這家廠商）",
    activityName: activity?.name ?? "（找不到這個活動）",
    contactCount: assignment?.contactCount ?? 0,
    daysSinceLastSent: assignment?.daysSinceLastSent ?? null,
    todoId: findTodo(data.todos, kind, vendorId, activityId)?.id,
  };
}

function findDraft(data: MemberPageData, kind: MailDraft["kind"], vendorId: string, activityId: string) {
  return data.drafts.find((d) => d.kind === kind && d.vendorId === vendorId && d.activityId === activityId);
}

function userText(kind: ActionKind, ctx: Context): string {
  return `${ACTION_LABEL[kind]}・${ctx.vendorName}（${ctx.activityName}）`;
}

function mailTurn(
  data: MemberPageData,
  kind: MailDraft["kind"],
  vendorId: string,
  activityId: string,
  intro: (ctx: Context, draft: MailDraft) => string,
): AssistantTurn {
  const ctx = contextFor(data, kind, vendorId, activityId);
  const draft = findDraft(data, kind, vendorId, activityId);
  if (!draft) {
    return {
      userText: userText(kind, ctx),
      assistantText: `目前還沒有${ctx.vendorName}的${ACTION_LABEL[kind]}草稿（假資料裡沒有）。`,
      card: null,
      todoId: ctx.todoId,
    };
  }
  return { userText: userText(kind, ctx), assistantText: intro(ctx, draft), card: { type: "mail", draft }, todoId: ctx.todoId };
}

/** 催信：套用催信公版，提到上次寄的企劃書。 */
export function startFollowUp(data: MemberPageData, vendorId: string, activityId: string): AssistantTurn {
  return mailTurn(data, "followup", vendorId, activityId, (ctx) => {
    const days = ctx.daysSinceLastSent === null ? "" : `，距上次寄信 ${ctx.daysSinceLastSent} 天`;
    return `這是第 ${ctx.contactCount + 1} 次聯絡${days}。我套用了催信公版，並提到上次寄的企劃書，請確認：`;
  });
}

/** 起草邀約：第一次聯絡。 */
export function startInvite(data: MemberPageData, vendorId: string, activityId: string): AssistantTurn {
  return mailTurn(data, "invite", vendorId, activityId, (_ctx, draft) => {
    const contact = data.vendors.find((v) => v.id === vendorId)?.contactName ?? "窗口";
    return `已帶入窗口${contact}、活動資訊和附件（${draft.attachments.join("、")}），請確認：`;
  });
}

/** 修改草稿：公關長退回的草稿。 */
export function startRevise(data: MemberPageData, vendorId: string, activityId: string): AssistantTurn {
  return mailTurn(data, "revise", vendorId, activityId, (_ctx, draft) =>
    draft.leadComment
      ? `公關長留言：「${draft.leadComment}」。已照留言修改，其他內容沒動，請再確認一次：`
      : "這是被退回的草稿，請修改後再送出：",
  );
}

/** 補登回覆：對方從 Email 以外的管道回覆，把內容貼進來。 */
export function startReplyLog(data: MemberPageData, vendorId: string, activityId: string): AssistantTurn {
  const ctx = contextFor(data, "reply", vendorId, activityId);
  return {
    userText: userText("reply", ctx),
    assistantText: `把${ctx.vendorName}的回覆貼上來，我會記成一筆紀錄，並建議下一步（例如補寄企劃書或約時間洽談）。`,
    card: { type: "reply", vendorId, activityId, vendorName: ctx.vendorName },
    todoId: ctx.todoId,
  };
}

const STARTERS: Record<ActionKind, (data: MemberPageData, vendorId: string, activityId: string) => AssistantTurn> = {
  followup: startFollowUp,
  invite: startInvite,
  revise: startRevise,
  reply: startReplyLog,
};

/** 按鈕和打字最後都呼叫這個。 */
export function startAction(data: MemberPageData, kind: ActionKind, vendorId: string, activityId: string): AssistantTurn {
  return STARTERS[kind](data, vendorId, activityId);
}

/** 同一個動作＋廠商＋活動對應到哪件待辦（從廠商列按的也能把待辦標完成）。 */
export function findTodo(todos: readonly Todo[], kind: ActionKind, vendorId: string, activityId: string): Todo | undefined {
  return todos.find((t) => t.action === kind && t.vendorId === vendorId && t.activityId === activityId);
}

/** 下一件待辦：依日期排序後第一件還沒做的。排序規則待定（D-034），目前只看日期。 */
export function nextTodo(todos: readonly Todo[], doneIds: ReadonlySet<string>): Todo | null {
  return sortTodos(todos).find((t) => !doneIds.has(t.id)) ?? null;
}

// 打字時認得的說法。順序有意義：「修改草稿」要比「草稿」先比對。
const KEYWORDS: [string, ActionKind][] = [
  ["催信", "followup"],
  ["催", "followup"],
  ["修改草稿", "revise"],
  ["改草稿", "revise"],
  ["補登", "reply"],
  ["回覆", "reply"],
  ["邀約", "invite"],
  ["邀請", "invite"],
];

export interface ParsedCommand {
  kind: ActionKind;
  vendorId: string;
  activityId: string;
}

/**
 * 把打的字對應到動作。目前不呼叫 AI，只認「動作關鍵字＋廠商名稱」，
 * 例如「催信 青禾便當」「幫我起草晨光飲料的邀約」。
 * 廠商負責多個活動時，取第一個有這個下一步的活動，沒有就取第一個。
 */
export function parseCommand(data: MemberPageData, text: string): ParsedCommand | null {
  const kind = KEYWORDS.find(([word]) => text.includes(word))?.[1];
  // 長的名字先比，避免短名字剛好是長名字的一部分
  const vendor = [...data.vendors].sort((a, b) => b.name.length - a.name.length).find((v) => text.includes(v.name));
  if (!kind || !vendor) return null;
  const mine = data.assignments.filter((a) => a.vendorId === vendor.id);
  const assignment = mine.find((a) => a.nextStep === kind) ?? mine[0];
  if (!assignment) return null;
  return { kind, vendorId: vendor.id, activityId: assignment.activityId };
}

export const HELP_TEXT =
  "我目前聽得懂「動作＋廠商名稱」，例如：催信 青禾便當、起草邀約 晨光飲料、修改草稿 晨曦咖啡、補登回覆 山嵐文具。也可以直接按左邊的按鈕。";

/** 打字送出：認得就走跟按鈕一樣的 startAction；認不得就回說明。 */
export function respondToText(data: MemberPageData, text: string): AssistantTurn {
  const trimmed = text.trim();
  const parsed = parseCommand(data, trimmed);
  if (!parsed) return { userText: trimmed, assistantText: HELP_TEXT, card: null };
  return { ...startAction(data, parsed.kind, parsed.vendorId, parsed.activityId), userText: trimmed };
}
