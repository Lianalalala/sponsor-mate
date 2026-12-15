"use client";

// 首頁 Agent 對話裡的「建立活動」卡片（12/13）。
// 表單和活動頁共用 components/events/event-form.tsx（12/16 F4）：先讓 AI 讀企劃書（不寫入），
// 公關長確認、補完必填、可以修改簡介與合作需求後按「建立活動」才寫進活動紀錄（企劃書存社團雲端）。
// Agent 只能讓這張卡片出現，寫入一律由這裡的按鈕觸發（D-037、D-038）。

import { useState } from "react";

import { EventForm, type CreatedEvent } from "@/components/events/event-form";
import { Badge, Button, Card } from "@/components/ui";

export type { CreatedEvent };

export default function CreateEventCard({ onCreated }: { onCreated: (event: CreatedEvent) => void }) {
  const [state, setState] = useState<"editing" | "created" | "cancelled">("editing");
  const [created, setCreated] = useState<CreatedEvent | null>(null);

  if (state === "cancelled") {
    return <Card className="px-4 py-3 text-table text-text-muted">已取消建立活動。</Card>;
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <span className="text-body font-medium text-text">建立活動{created ? `：${created.name}` : ""}</span>
        <span className="ml-auto">
          {state === "created"
            ? <Badge tone="green" dot>已建立 {created?.id}</Badge>
            : <Badge tone="yellow" dot>待確認</Badge>}
        </span>
      </div>

      {state === "created" && created ? (
        <p className="px-4 py-3 text-table text-text">
          已建立「{created.name}」，企劃書存在社團雲端的「最強一人公關部」資料夾。
          {created.proposalLink && <a href={created.proposalLink} target="_blank" rel="noopener noreferrer" className="ml-1 text-text underline underline-offset-4 hover:text-text-muted">查看企劃書</a>}
        </p>
      ) : (
        <EventForm
          size="sm"
          className="px-4 pt-3"
          actionsClassName="-mx-4 mt-3 border-t border-border bg-surface px-4 py-2.5"
          onCreated={(event) => {
            setCreated(event);
            setState("created");
            onCreated(event);
          }}
          extraActions={(busy) => (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setState("cancelled")}>
              取消
            </Button>
          )}
        />
      )}
    </Card>
  );
}
