"use client";

import { useState } from "react";

import { Avatar, Badge, Button, Callout, Card, Select } from "@/components/ui";
import type { AssignmentCard as CardData } from "@/lib/agent/assignment-tools";

import { useAssign } from "./use-assign";

// 分配確認卡（M7）：Agent 的 propose_assignment／suggest_assignment 產生，按「確認分配」／「全部確認」才寫入。
// 平均分配方案可以在卡片上逐家調整負責人；伺服器寫入前會用最新資料再檢查一次。

export default function AssignmentCard({ card, onDone }: {
  card: CardData;
  /** 分配寫入（或復原）後通知外層重新讀待辦，側邊欄徽章才會跟著變（12/16 G3） */
  onDone?: () => void;
}) {
  const nameOf = (email: string) => card.members.find((m) => m.email === email)?.name ?? email;
  const [plan, setPlan] = useState(() => card.groups.flatMap((g) => g.vendors.map((v) => ({ ...v, assigneeEmail: g.assigneeEmail }))));
  const [state, setState] = useState<"open" | "done" | "cancelled">("open");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const assign = useAssign(() => { setState("done"); onDone?.(); });

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await assign(card.eventId, plan.map((p) => ({ vendorId: p.id, assigneeEmail: p.assigneeEmail })), `已分配 ${plan.length} 家廠商`);
      setState("done");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (state === "cancelled") return <li><Card className="px-4 py-3 text-table text-text-muted">已取消這次分配。</Card></li>;

  const people = [...new Set(plan.map((p) => p.assigneeEmail))];
  return (
    <li>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <span className="text-body font-medium text-text">{card.kind === "plan" ? "平均分配方案" : "分配廠商"}</span>
          <span className="text-table text-text-muted">{card.eventName}</span>
          <span className="ml-auto">{state === "done" ? <Badge tone="green" dot>已分配</Badge> : <Badge tone="yellow" dot>待確認</Badge>}</span>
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
                      {row.current && row.current !== row.assigneeEmail && <span className="text-caption text-orange-fg">原本是 {nameOf(row.current)}</span>}
                      {state === "open" && (
                        <Select
                          aria-label={`改由誰負責 ${row.name}`}
                          value={row.assigneeEmail}
                          disabled={busy}
                          onChange={(e) => setPlan(plan.map((p) => (p.id === row.id ? { ...p, assigneeEmail: e.target.value } : p)))}
                          className="h-7 w-32"
                        >
                          {card.members.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                        </Select>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {card.skipped.length > 0 && (
            <p className="text-caption text-text-muted">不會分配：{card.skipped.map((s) => `${s.name}（${s.reason}）`).join("、")}</p>
          )}
          {error && <Callout tone="error">{error}</Callout>}
        </div>
        {state === "open" && (
          <div className="flex gap-2 border-t border-border bg-surface px-4 py-2.5">
            <Button variant="primary" size="sm" loading={busy} disabled={plan.length === 0} onClick={() => void confirm()}>
              {busy ? "分配中…" : card.kind === "plan" ? "全部確認" : "確認分配"}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setState("cancelled")}>取消</Button>
          </div>
        )}
      </Card>
    </li>
  );
}
