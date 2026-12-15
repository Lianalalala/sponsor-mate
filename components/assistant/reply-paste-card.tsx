"use client";

import { useId, useState } from "react";

import { Button, Callout, Card, Textarea } from "@/components/ui";

// 補登回覆：對方從 LINE、電話等 Email 以外的管道回覆時，把內容貼進來（D-004 人工補登）。
// 這裡只負責畫面；送出只呼叫 onSubmit，不存檔、不呼叫 AI。

export interface ReplyPasteCardProps {
  vendorName: string;
  saved: boolean;
  onSubmit: (text: string) => void;
}

export default function ReplyPasteCard({ vendorName, saved, onSubmit }: ReplyPasteCardProps) {
  const [text, setText] = useState("");
  const id = useId();

  return (
    <Card className="flex flex-col gap-2.5 p-4">
      <label htmlFor={id} className="text-table text-text-muted">
        {vendorName}的回覆（Email、LINE、電話筆記都可以）
      </label>
      <Textarea
        id={id}
        rows={4}
        value={text}
        disabled={saved}
        onChange={(e) => setText(e.target.value)}
        placeholder="把對方的回覆貼在這裡"
        className="resize-y"
      />
      {saved ? (
        <Callout tone="success">已記下回覆</Callout>
      ) : (
        <Button variant="primary" size="sm" disabled={!text.trim()} onClick={() => onSubmit(text.trim())} className="self-start">
          記下回覆
        </Button>
      )}
    </Card>
  );
}
