"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import DraftCard from "@/components/assistant/draft-card";
import {
  Button, ButtonLink, Callout, CountBadge, EmptyState, IconArrowRight, IconCheck, IconChevronDown, IconChevronRight, IconSparkle, Spinner, StatusChip, cn,
} from "@/components/ui";
import type { DraftCardData } from "@/lib/agent/cards";
import { draftRequest } from "@/lib/tasks/ask";
import type { TaskCategory, TaskItem } from "@/lib/tasks/compute";
import { TASK_CHANGING_STATUSES } from "@/lib/tasks/status";

// 待辦清單（版面參考 Attio 的 Tasks：分組清單、每列右邊是操作按鈕）。0 筆的類別收起來。

const ask = (text: string) => `/dashboard?ask=${encodeURIComponent(text)}`;

export default function TasksView({ categories, role }: { categories: TaskCategory[]; role: "pr_lead" | "member" }) {
  const router = useRouter();
  const total = categories.reduce((n, c) => n + c.items.length, 0);
  if (total === 0) {
    return (
      <EmptyState
        icon={<IconCheck />}
        title="目前沒有待辦"
        description={role === "pr_lead" ? "分配廠商、組員送審的信、寄送結果待確認的信都會列在這裡。" : "公關長分配廠商給你之後，要寫的信會列在這裡。"}
        action={<ButtonLink href="/dashboard" size="sm" icon={<IconSparkle size={12} />}>到首頁問 Agent</ButtonLink>}
      />
    );
  }
  return (
    <div className="space-y-4">
      {categories.map((c) => <Category key={c.key} category={c} onChanged={() => router.refresh()} />)}
    </div>
  );
}

function Category({ category, onChanged }: { category: TaskCategory; onChanged: () => void }) {
  const [open, setOpen] = useState(category.items.length > 0);
  const empty = category.items.length === 0;
  return (
    <section aria-label={category.label} className="rounded-card border border-border bg-canvas">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        disabled={empty}
        aria-expanded={open}
        className={cn("flex h-10 w-full items-center gap-2 px-3 text-left focus-visible:outline-2 focus-visible:outline-rose", empty ? "cursor-default text-text-faint" : "text-text hover:bg-surface", open && !empty && "border-b border-border")}
      >
        {empty ? <span className="size-3.5" /> : open ? <IconChevronDown size={14} className="text-text-muted" /> : <IconChevronRight size={14} className="text-text-muted" />}
        <span className="text-body font-medium">{category.label}</span>
        {empty ? <span className="text-caption tabular-nums">0</span> : <CountBadge count={category.count} />}
      </button>
      {open && !empty && (
        <ul className="divide-y divide-border">
          {category.items.map((item) => <Row key={item.id} kind={category.key} item={item} onChanged={onChanged} />)}
        </ul>
      )}
    </section>
  );
}

function Row({ kind, item, onChanged }: { kind: TaskCategory["key"]; item: TaskItem; onChanged: () => void }) {
  const [card, setCard] = useState<DraftCardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function openCard() {
    if (card) return setCard(null);
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/mail-drafts/card", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftId: item.draftId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "打不開這封信，請重新整理。");
      setCard(data.card);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  let title: string;
  let detail = "";
  let actions: React.ReactNode = null;
  switch (kind) {
    case "assign":
      title = `「${item.eventName}」還有 ${item.count} 家未分配`;
      actions = (
        <>
          <ButtonLink href={`/workspace/vendors?activity=${encodeURIComponent(item.eventId ?? "")}&filter=unassigned`} size="sm">到廠商頁</ButtonLink>
          <ButtonLink href={ask(`幫我把${item.eventName}還沒分配的廠商平均分給大家`)} variant="primary" size="sm" icon={<IconSparkle size={12} />}>請 Agent 平均分配</ButtonLink>
        </>
      );
      break;
    case "import_review":
      title = `有 ${item.count} 批匯入需要核對`;
      actions = <ButtonLink href="/import" size="sm" icon={<IconArrowRight size={12} />}>到匯入頁</ButtonLink>;
      break;
    case "send_unknown":
      title = item.vendorName ?? "";
      detail = `${item.eventName}・請到社團 Gmail 的寄件備份確認，不要重寄`;
      actions = <ButtonLink href={`/mail?event=${encodeURIComponent(item.eventId ?? "")}`} size="sm">到邀約信頁確認</ButtonLink>;
      break;
    case "write":
      title = item.vendorName ?? "";
      detail = `${item.eventName}${item.hasEmail ? "" : "・沒有 Email，寫好要用其他管道聯絡"}`;
      actions = item.draftId ? (
        <Button size="sm" onClick={() => void openCard()} disabled={loading}>{card ? "收起" : "打開草稿"}</Button>
      ) : (
        <ButtonLink href={ask(draftRequest(item.vendorName ?? "", item.eventName ?? ""))} variant="primary" size="sm" icon={<IconSparkle size={12} />}>請 Agent 擬稿</ButtonLink>
      );
      break;
    default:
      // approve、drafts、rejected：打開同一張信件卡片
      title = item.vendorName ?? "";
      detail = [item.eventName, kind === "approve" && item.submittedBy ? `${item.submittedBy} 送審` : "", kind === "rejected" && item.rejectNote ? `退回原因：${item.rejectNote}` : ""].filter(Boolean).join("・");
      actions = <Button variant={kind === "approve" ? "primary" : "secondary"} size="sm" onClick={() => void openCard()} disabled={loading}>{card ? "收起" : kind === "approve" ? "審核" : "打開"}</Button>;
  }

  return (
    <li className="px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body text-text">{title}</p>
          {detail && <p className="truncate text-caption text-text-muted">{detail}</p>}
        </div>
        {item.status && item.status !== "assigned" && <StatusChip status={item.status} />}
        {loading && <Spinner />}
        <div className="flex items-center gap-1.5">{actions}</div>
      </div>
      {error && <Callout tone="error" className="mt-2">{error}</Callout>}
      {card && (
        <ul className="mt-2">
          <DraftCard draft={card} onChanged={(status) => { if (TASK_CHANGING_STATUSES.includes(status)) onChanged(); }} />
        </ul>
      )}
    </li>
  );
}
