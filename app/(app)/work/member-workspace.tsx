"use client";

import { useRef, useState } from "react";

import AssistantPanel, { type AssistantMessage } from "@/components/assistant/assistant-panel";
import MailCard, { type MailCardStatus } from "@/components/assistant/mail-card";
import ReplyPasteCard from "@/components/assistant/reply-paste-card";
import {
  nextTodo, respondToText, startAction, type AssistantCard, type AssistantTurn,
} from "@/lib/member-page/actions";
import type { ActionKind, MemberPageData } from "@/lib/member-page/types";

import AssignmentList from "./assignment-list";
import TodoList from "./todo-list";

/** 左邊所有按鈕都呼叫這一個，裡面再呼叫 lib/member-page/actions.ts 的 startAction。 */
export type RunAction = (kind: ActionKind, vendorId: string, activityId: string) => void;

interface ChatItem {
  id: string;
  role: AssistantMessage["role"];
  text: string;
  card?: AssistantCard;
  todoId?: string;
}

/** 卡片狀態：信件卡片用 MailCardStatus，補登回覆用 "saved" */
type CardState = MailCardStatus | "saved";

export default function MemberWorkspace({ data, canSend }: { data: MemberPageData; canSend: boolean }) {
  const nextId = useRef(0);
  const panelRef = useRef<HTMLElement>(null);
  const newId = () => `m${nextId.current++}`;

  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(new Set());
  const [cardStates, setCardStates] = useState<Record<string, CardState>>({});
  const [chat, setChat] = useState<ChatItem[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      text: `你好！今天有 ${data.todos.length} 件待辦。按左邊的按鈕，或在下面打字（例如：催信 青禾便當），我會幫你準備好信件。`,
    },
  ]);

  /** 把一次動作的結果加進對話。opener 是對話裡第一行（使用者那句，或「下一件待辦」提示）。 */
  function turnToItems(turn: AssistantTurn, opener: ChatItem): ChatItem[] {
    return [opener, { id: newId(), role: "assistant", text: turn.assistantText, card: turn.card ?? undefined, todoId: turn.todoId }];
  }

  // 按鈕 → startAction；打字 → respondToText（裡面也是 startAction）
  const runAction: RunAction = (kind, vendorId, activityId) => {
    const turn = startAction(data, kind, vendorId, activityId);
    setChat((c) => [...c, ...turnToItems(turn, { id: newId(), role: "user", text: turn.userText })]);
    // 手機寬度時小幫手排在下面，按了左邊的按鈕要捲過去，不然看不到卡片
    const panel = panelRef.current;
    if (panel && panel.getBoundingClientRect().top > window.innerHeight / 2) {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  function handleSend(text: string) {
    const turn = respondToText(data, text);
    setChat((c) => [...c, ...turnToItems(turn, { id: newId(), role: "user", text: turn.userText })]);
  }

  /** 卡片完成（送審／寄出／記下回覆）：只改畫面狀態，然後自動帶出下一件待辦。 */
  function finishCard(item: ChatItem, state: CardState, doneText: string) {
    setCardStates((s) => ({ ...s, [item.id]: state }));

    const updatedDone = new Set(doneIds);
    if (item.todoId) updatedDone.add(item.todoId);
    setDoneIds(updatedDone);

    const next = nextTodo(data.todos, updatedDone);
    const followUp: ChatItem[] = [{ id: newId(), role: "assistant", text: doneText }];
    if (next) {
      const turn = startAction(data, next.action, next.vendorId, next.activityId);
      followUp.push(...turnToItems(turn, { id: newId(), role: "divider", text: `下一件待辦：${next.title}` }));
    } else {
      followUp.push({ id: newId(), role: "assistant", text: "待辦都處理完了！" });
    }
    setChat((c) => [...c, ...followUp]);
  }

  function renderCard(item: ChatItem) {
    const card = item.card;
    if (!card) return undefined;
    const state = cardStates[item.id];

    if (card.type === "reply") {
      return (
        <ReplyPasteCard
          vendorName={card.vendorName}
          saved={state === "saved"}
          onSubmit={() =>
            finishCard(item, "saved", `已記下${card.vendorName}的回覆（示意：沒有存檔）。之後這裡會整理成紀錄，並建議下一步。`)
          }
        />
      );
    }

    const { draft } = card;
    return (
      <MailCard
        to={draft.to}
        subject={draft.subject}
        attachments={draft.attachments}
        body={draft.body}
        checks={draft.checks}
        canSend={canSend}
        status={state === "submitted" || state === "sent" ? state : "draft"}
        demo
        onSubmit={() =>
          canSend
            ? finishCard(item, "sent", "已寄出（示意：沒有呼叫 Gmail）。")
            : finishCard(item, "submitted", "已送公關長審核（示意：只改了畫面）。公關長核准後才會寄出。")
        }
      />
    );
  }

  const messages: AssistantMessage[] = chat.map((item) => ({
    id: item.id,
    role: item.role,
    text: item.text,
    content: renderCard(item),
  }));

  return (
    <div className="mx-auto flex max-w-[1440px] flex-wrap items-start gap-6 px-4 py-6 sm:px-8">
      <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
        <TodoList todos={data.todos} today={data.today} doneIds={doneIds} onAction={runAction} />
        <AssignmentList
          activities={data.activities}
          vendors={data.vendors}
          assignments={data.assignments}
          onAction={runAction}
        />
      </main>
      <AssistantPanel
        ref={panelRef}
        messages={messages}
        onSend={handleSend}
        className="h-[640px] flex-[1_1_380px] lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]"
        badge={
          canSend ? (
            <span className="rounded-full bg-[#E7F5EC] px-2 py-0.5 text-xs text-[#1E6B3A]">可自行寄信</span>
          ) : (
            <span className="rounded-full bg-[#F0F1F3] px-2 py-0.5 text-xs text-[#3F4752]">寄信需公關長核准</span>
          )
        }
      />
    </div>
  );
}
