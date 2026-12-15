"use client";

import { useState } from "react";

import DraftCard from "@/components/assistant/draft-card";
import {
  Avatar, Badge, Button, Callout, Card, cn, IconCheck, IconClock, IconEdit, IconFile, IconRefresh, IconSend, Select, StatusChip,
} from "@/components/ui";
import type { AssignmentCard as CardData } from "@/lib/agent/assignment-tools";
import type { DraftCardData } from "@/lib/agent/cards";

import { DRAFT_CARDS, PLAN_CARD, SINGLE_CARD } from "./data";
import { PreviewSection, Screen } from "./frame";

// 分配確認卡（M7）與信件卡片（M9）。
// - 真正的 assignment-card.tsx 按「確認分配」會呼叫 /api/assignments：這裡照它的樣式畫靜態版本（可以在卡片上改負責人，只改畫面）。
// - 信件卡片：已送審（組員看）、寄送中、已寄出、寄送結果待確認 這幾種狀態，真正的 draft-card.tsx 不會出現任何寫入按鈕，直接用；
//   草稿待確認、已核准 會出現核准並寄出／編輯／重寫，這裡畫靜態版本。整頁另外有 PreviewGuard 擋住所有按鈕。

function AssignmentPreview({ card }: { card: CardData }) {
  const nameOf = (email: string) => card.members.find((m) => m.email === email)?.name ?? email;
  const [plan, setPlan] = useState(() => card.groups.flatMap((g) => g.vendors.map((v) => ({ ...v, assigneeEmail: g.assigneeEmail }))));
  const people = [...new Set(card.groups.map((g) => g.assigneeEmail))];
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <span className="text-body font-medium text-text">{card.kind === "plan" ? "平均分配方案" : "分配廠商"}</span>
        <span className="text-table text-text-muted">{card.eventName}</span>
        <span className="ml-auto"><Badge tone="yellow" dot>待確認</Badge></span>
      </div>
      <div className="space-y-3 px-4 py-3">
        {people.map((email) => {
          const rows = plan.filter((p) => p.assigneeEmail === email);
          return (
            <section key={email} aria-label={`${nameOf(email)} 負責的廠商`}>
              <p className="mb-1.5 flex items-center gap-2 text-table font-medium text-text">
                <Avatar name={nameOf(email)} size={18} />
                {nameOf(email)}
                <span className="tabular-nums text-text-faint">{rows.length} 家</span>
              </p>
              <ul className="divide-y divide-border rounded-control border border-border">
                {rows.map((row) => (
                  <li key={row.id} className="flex items-center gap-2 px-2.5 py-1.5 text-table">
                    <span className="min-w-0 flex-1 truncate text-text">{row.name}</span>
                    <Select
                      aria-label={`改由誰負責 ${row.name}`}
                      value={row.assigneeEmail}
                      onChange={(e) => setPlan(plan.map((p) => (p.id === row.id ? { ...p, assigneeEmail: e.target.value } : p)))}
                      className="h-7 w-32"
                    >
                      {card.members.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                    </Select>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {card.skipped.length > 0 && <p className="text-caption text-text-muted">不會分配：{card.skipped.map((s) => `${s.name}（${s.reason}）`).join("、")}</p>}
      </div>
      <div className="flex gap-2 border-t border-border bg-surface px-4 py-2.5">
        <Button variant="primary" size="sm">{card.kind === "plan" ? "全部確認" : "確認分配"}</Button>
        <Button variant="secondary" size="sm">取消</Button>
      </div>
    </Card>
  );
}

export function AssignmentSection() {
  return (
    <PreviewSection id="assignment" title="分配確認卡" description="Agent 的 propose_assignment／suggest_assignment 只產生卡片，按確認才寫入。平均分配方案由程式算（lib/assignments/split.ts）。">
      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label="「把示範單車、範例樂器分給陳小華」">
          <ChatTurn ask="把示範單車、範例樂器分給陳小華" reply="好的，請確認下面的分配；按「確認分配」才會寫入。">
            <AssignmentPreview card={SINGLE_CARD} />
          </ChatTurn>
        </Screen>
        <Screen label="「幫我把春季音樂祭還沒分配的廠商平均分給大家」">
          <ChatTurn ask="幫我把春季音樂祭還沒分配的廠商平均分給大家" reply="春季音樂祭還有 11 家可以分配，平均分給 3 位。可以在卡片上逐家調整，按「全部確認」才會寫入。">
            <AssignmentPreview card={PLAN_CARD} />
          </ChatTurn>
        </Screen>
      </div>
    </PreviewSection>
  );
}

function ChatTurn({ ask, reply, children }: { ask: string; reply: string; children: React.ReactNode }) {
  return (
    <ol className="space-y-4">
      <li className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-card bg-subtle px-3 py-2 text-body text-text">{ask}</p>
      </li>
      <li className="space-y-3">
        <p className="whitespace-pre-wrap text-body leading-relaxed text-text">{reply}</p>
        {children}
      </li>
    </ol>
  );
}

/** 草稿待確認／已核准：照 draft-card.tsx 的樣式（按鈕不會動作） */
function OpenDraftPreview({ draft }: { draft: DraftCardData }) {
  return (
    <li>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <span className="text-body font-medium text-text">{draft.vendorName}</span>
          <span className="text-table text-text-muted">{draft.eventName}</span>
          <StatusChip status={draft.status} className="ml-auto" />
        </div>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-table">
            <dt className="text-text-muted">收件者</dt>
            <dd className="break-words text-text">{draft.to.join("、")}</dd>
            <dt className="text-text-muted">主旨</dt>
            <dd className="break-words font-medium text-text">{draft.subject}</dd>
            <dt className="text-text-muted">附件</dt>
            <dd>
              <ul className="flex flex-wrap gap-1.5">
                {draft.attachments.map((a) => (
                  <li key={a} className="inline-flex items-center gap-1 rounded-control border border-border bg-surface px-1.5 py-0.5 text-caption text-text">
                    <IconFile size={12} className="text-text-muted" />
                    企劃書 {a}
                  </li>
                ))}
              </ul>
            </dd>
          </dl>
          <div className="border-t border-border pt-3">
            <p className={cn("whitespace-pre-wrap text-body leading-relaxed text-text", "line-clamp-6")}>{draft.body}</p>
            <button type="button" className="mt-1 text-caption text-text-muted hover:text-text">看完整內容</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-4 py-2.5">
          <Button variant="primary" size="sm" icon={<IconSend size={12} />}>{draft.approved ? "寄出" : "核准並寄出"}</Button>
          <Button variant="secondary" size="sm" icon={<IconEdit size={12} />}>編輯</Button>
          <Button variant="secondary" size="sm" icon={<IconClock size={12} />}>稍後再確認</Button>
          <Button variant="ghost" size="sm" icon={<IconRefresh size={12} />}>用最新資料重寫</Button>
        </div>
      </Card>
    </li>
  );
}

/** 組員沒有寄信權限時的按鈕列（送公關長審核） */
function SubmitDraftPreview({ draft }: { draft: DraftCardData }) {
  return (
    <li>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <span className="text-body font-medium text-text">{draft.vendorName}</span>
          <span className="text-table text-text-muted">{draft.eventName}</span>
          <StatusChip status="rejected" className="ml-auto" />
        </div>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-table">
            <dt className="text-text-muted">收件者</dt>
            <dd className="break-words text-text">{draft.to.join("、")}</dd>
            <dt className="text-text-muted">主旨</dt>
            <dd className="break-words font-medium text-text">{draft.subject}</dd>
          </dl>
          <Callout tone="warning" title="公關長退回的原因">請補上活動日期與攤位位置</Callout>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-4 py-2.5">
          <Button variant="primary" size="sm" icon={<IconCheck size={12} />}>送公關長審核</Button>
          <Button variant="secondary" size="sm" icon={<IconEdit size={12} />}>編輯</Button>
          <Button variant="secondary" size="sm" icon={<IconClock size={12} />}>稍後再確認</Button>
        </div>
      </Card>
    </li>
  );
}

export function MailSection() {
  const states: { label: string; node: React.ReactNode }[] = [
    { label: "草稿待確認（公關長：核准並寄出）", node: <OpenDraftPreview draft={DRAFT_CARDS.draft} /> },
    { label: "已送審（組員看到的樣子）", node: <DraftCard draft={DRAFT_CARDS.in_review} /> },
    { label: "已核准", node: <OpenDraftPreview draft={DRAFT_CARDS.approved} /> },
    { label: "寄送中", node: <DraftCard draft={DRAFT_CARDS.sending} /> },
    { label: "已寄出", node: <DraftCard draft={DRAFT_CARDS.sent} /> },
    { label: "寄送結果待確認", node: <DraftCard draft={DRAFT_CARDS.unknown} /> },
  ];
  return (
    <PreviewSection id="mail" title="信件卡片" description="首頁對話與待辦共用同一張卡片。狀態用 StatusChip，整個 App 同一個狀態同一個顏色。">
      <div className="grid gap-6 xl:grid-cols-2">
        {states.map((s) => (
          <Screen key={s.label} label={s.label}>
            <ul>{s.node}</ul>
          </Screen>
        ))}
        <Screen label="送審被退回（組員、沒有開放自行寄信）">
          <ul><SubmitDraftPreview draft={{ ...DRAFT_CARDS.draft, vendorName: "範例眼鏡", to: ["glasses@example-optical.example"], status: "rejected", mode: "submit" }} /></ul>
        </Screen>
      </div>
    </PreviewSection>
  );
}
