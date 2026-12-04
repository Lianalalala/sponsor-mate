"use client";

import { useRef, useState } from "react";

import AssistantPanel, { type AssistantMessage } from "@/components/assistant/assistant-panel";
import MailCard from "@/components/assistant/mail-card";
import TaskCard from "@/components/assistant/task-card";
import UnknownSendCard from "@/components/assistant/unknown-send-card";
import VendorProposalCard, { type ProposalDecision } from "@/components/assistant/vendor-proposal-card";
import {
  gmailSearchFor, nextCardId, openPendingCard, respondToLeadText, type LeadCard, type LeadTurn,
} from "@/lib/lead-page/actions";
import { compareVendors } from "@/lib/lead-page/proposal";
import { formatTaskDate } from "@/lib/lead-page/task-date";
import type { LeadPageData, TimelineItem } from "@/lib/lead-page/types";
import { buildPendingList, computeStats, formatTime, upcomingTimeline, UPCOMING_DAYS, type PendingRow } from "@/lib/lead-page/view";

import PendingList from "./pending-list";
import StatsRow from "./stats-row";
import UpcomingList from "./upcoming-list";

interface ChatItem {
  id: string;
  role: AssistantMessage["role"];
  text: string;
  card?: LeadCard;
  pendingId?: string;
}

/** 卡片處理完的結果（只存在畫面上） */
type CardResult = "sent" | "returned" | "confirmed_sent" | "confirmed_not_sent" | `proposal_${ProposalDecision}` | "saved";

const PROPOSAL_DONE: Record<ProposalDecision, (name: string, existing?: string) => string> = {
  returned: (name) => `已退回「${name}」的提案（示意：沒有存檔）。`,
  merged: (name, existing) => `已把「${name}」併入既有的「${existing}」，不新增一筆（示意：沒有存檔）。`,
  added: (name) => `已確認新增「${name}」（示意：沒有存檔）。之後可以到廠商頁分配負責組員。`,
};

export default function LeadWorkspace({ data: baseData }: { data: LeadPageData }) {
  const nextId = useRef(0);
  const panelRef = useRef<HTMLElement>(null);
  const newId = () => `m${nextId.current++}`;

  /** 畫面上已處理掉的待處理 id（只改畫面，不存檔） */
  const [resolved, setResolved] = useState<ReadonlySet<string>>(new Set());
  /** 這次在畫面上新增的確定寄出封數 */
  const [sentAdded, setSentAdded] = useState(0);
  const [cardResults, setCardResults] = useState<Record<string, CardResult>>({});
  /** 這次在畫面上儲存的任務（重新整理就會消失） */
  const [addedTasks, setAddedTasks] = useState<TimelineItem[]>([]);
  const data: LeadPageData = { ...baseData, timeline: [...baseData.timeline, ...addedTasks] };
  const [chat, setChat] = useState<ChatItem[]>(() => [
    { id: "welcome", role: "assistant", text: "你好！按左邊待處理的按鈕，或打字（例如：審核 晨光飲料、結果不明、下週三提醒我跟指導老師回報進度），我會整理成卡片。寄出一定要你在卡片上按按鈕。" },
  ]);

  const stats = computeStats(data, resolved, sentAdded);
  const pending = buildPendingList(data, resolved);
  const upcoming = upcomingTimeline(data.timeline, data.today, resolved);
  const quotaFull = stats.sentToday >= stats.dailyLimit;

  function turnToItems(turn: LeadTurn, opener: ChatItem): ChatItem[] {
    // 同一件已經有還沒處理的卡片在對話裡，就不再開第二張
    const alreadyOpen = turn.pendingId && chat.some((c) => c.pendingId === turn.pendingId && !cardResults[c.id]);
    if (alreadyOpen) {
      return [opener, { id: newId(), role: "assistant", text: "這件的卡片已經在上面了，往上捲就看得到。" }];
    }
    return [opener, { id: newId(), role: "assistant", text: turn.assistantText, card: turn.card ?? undefined, pendingId: turn.pendingId }];
  }

  function scrollToPanel() {
    // 手機寬度時小幫手排在下面，按了左邊的按鈕要捲過去，不然看不到卡片
    const panel = panelRef.current;
    if (panel && panel.getBoundingClientRect().top > window.innerHeight / 2) {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // 按鈕 → openPendingCard；打字 → respondToLeadText（裡面也是 openPendingCard）
  function openCard(row: PendingRow) {
    const turn = openPendingCard(data, row.id, resolved);
    setChat((c) => [...c, ...turnToItems(turn, { id: newId(), role: "user", text: turn.userText })]);
    scrollToPanel();
  }

  function handleSend(text: string) {
    const turn = respondToLeadText(data, text, resolved);
    setChat((c) => [...c, ...turnToItems(turn, { id: newId(), role: "user", text: turn.userText })]);
  }

  function complete(row: PendingRow) {
    setResolved((s) => new Set(s).add(row.id));
    setChat((c) => [...c, { id: newId(), role: "assistant", text: `已標記完成：${row.title}（示意：沒有存檔）` }]);
  }

  /** 卡片處理完：記下結果、更新額度，然後自動帶出下一件要開卡片的待處理。 */
  function finishCard(item: ChatItem, result: CardResult, doneText: string, addSent: number) {
    setCardResults((s) => ({ ...s, [item.id]: result }));
    if (addSent) setSentAdded((n) => n + addSent);

    const updated = new Set(resolved);
    if (item.pendingId) updated.add(item.pendingId);
    setResolved(updated);

    const followUp: ChatItem[] = [{ id: newId(), role: "assistant", text: doneText }];
    const next = nextCardId(data, updated);
    if (next) {
      const turn = openPendingCard(data, next, updated);
      followUp.push({ id: newId(), role: "divider", text: `下一件：${turn.userText}` });
      followUp.push({ id: newId(), role: "assistant", text: turn.assistantText, card: turn.card ?? undefined, pendingId: turn.pendingId });
    } else {
      followUp.push({ id: newId(), role: "assistant", text: "需要確認的事都處理完了！" });
    }
    setChat((c) => [...c, ...followUp]);
  }

  /** 儲存任務：加進時間軸（今天以前的會出現在待處理，兩週內的在「接下來兩週」） */
  function saveTask(item: ChatItem, title: string, date: string) {
    setCardResults((s) => ({ ...s, [item.id]: "saved" }));
    setAddedTasks((tasks) => [...tasks, { id: `task-${item.id}`, date, kind: "own_task", title }]);
    const diff = (Date.parse(date) - Date.parse(data.today)) / 86_400_000;
    const where = diff <= 0 ? "待處理" : diff <= UPCOMING_DAYS ? "「接下來兩週」" : "時間軸（超過兩週，先不顯示）";
    setChat((c) => [...c, { id: newId(), role: "assistant", text: `已儲存任務「${title}」，${formatTaskDate(date)}，放進${where}（示意：重新整理後就會消失）。` }]);
  }

  function renderCard(item: ChatItem) {
    const card = item.card;
    if (!card) return undefined;
    const result = cardResults[item.id];

    if (card.type === "review") {
      const r = data.reviews.find((x) => x.id === card.reviewId);
      if (!r) return undefined;
      return (
        <MailCard
          to={r.to}
          subject={r.subject}
          attachments={r.attachments}
          body={r.body}
          checks={r.checks}
          canSend
          status={result === "sent" ? "sent" : result === "returned" ? "returned" : "draft"}
          demo
          review={{ submittedBy: r.submittedBy, submittedLabel: formatTime(r.submittedAt, data.today), revision: r.revision, note: r.note }}
          sendBlockedReason={quotaFull ? `今日已寄 ${stats.sentToday} / ${stats.dailyLimit} 封，額度已滿，明天才能寄。` : undefined}
          onSubmit={() => finishCard(item, "sent", `已核准並寄出${r.vendorName}的${r.mailType}信（示意：沒有呼叫 Gmail）。今日額度 +1。`, 1)}
          onReturn={() => finishCard(item, "returned", `已退回給${r.submittedBy}（示意：只改了畫面）。${r.submittedBy}改好重送後會再出現在待處理。`, 0)}
        />
      );
    }

    if (card.type === "proposal") {
      const p = data.proposals.find((x) => x.id === card.proposalId);
      if (!p) return undefined;
      const match = p.existing ? compareVendors(p.proposed, p.existing) : null;
      return (
        <VendorProposalCard
          proposedBy={p.proposedBy}
          activityName={p.activityName}
          proposed={p.proposed}
          existing={p.existing}
          highlight={{ email: match?.sameEmailDomain ?? false, name: match?.similarName ?? false }}
          status={result?.startsWith("proposal_") ? (result.slice("proposal_".length) as ProposalDecision) : "open"}
          demo
          onDecide={(decision) => finishCard(item, `proposal_${decision}`, PROPOSAL_DONE[decision](p.proposed.name, p.existing?.name), 0)}
        />
      );
    }

    if (card.type === "task") {
      return (
        <TaskCard
          title={card.title}
          date={card.date}
          formatDate={formatTaskDate}
          saved={result === "saved"}
          demo
          onSave={(title, date) => saveTask(item, title, date)}
        />
      );
    }

    const u = data.unknownSends.find((x) => x.id === card.attemptId);
    if (!u) return undefined;
    const sentToday = u.sentAt.startsWith(data.today);
    return (
      <UnknownSendCard
        to={u.to}
        subject={u.subject}
        sentLabel={formatTime(u.sentAt, data.today)}
        sender={u.sender}
        searchQuery={gmailSearchFor(u)}
        status={result === "confirmed_sent" ? "sent" : result === "confirmed_not_sent" ? "not_sent" : "open"}
        demo
        onConfirm={(outcome) =>
          outcome === "sent"
            ? finishCard(item, "confirmed_sent", `已確認${u.vendorName}的${u.mailType}有寄出（示意：沒有存檔）。`, sentToday ? 1 : 0)
            : finishCard(item, "confirmed_not_sent", `已確認${u.vendorName}的${u.mailType}沒寄出，額度已釋放（示意：沒有存檔）。系統不會自動重寄；之後接上真的功能時，會回到${u.sender}的待辦，由組員決定要不要重寄。`, 0)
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
      <main className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-[22px] font-bold">首頁</h1>
          <span className="text-[#5B6470]">{formatTaskDate(data.today)}</span>
        </div>
        <StatsRow stats={stats} />
        <div className="flex flex-wrap items-start gap-5">
          <PendingList
            rows={pending}
            onOpenCard={openCard}
            onComplete={complete}
            onNewTask={() => handleSend("＋ 新增任務")}
          />
          <UpcomingList items={upcoming} today={data.today} />
        </div>
      </main>
      <AssistantPanel
        ref={panelRef}
        messages={messages}
        onSend={handleSend}
        placeholder="例如：下週三提醒我跟指導老師回報進度"
        className="h-[720px] flex-[1_1_360px] lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]"
        badge={<span className="rounded-full bg-[#F0F1F3] px-2 py-0.5 text-xs text-[#3F4752]">公關長模式</span>}
      />
    </div>
  );
}
