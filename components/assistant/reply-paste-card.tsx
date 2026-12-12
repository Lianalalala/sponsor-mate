"use client";

import { useId, useState } from "react";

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
    <div className="flex flex-col gap-2.5 rounded-xl border border-line-strong bg-field p-4">
      <label htmlFor={id} className="text-[13px] text-ink-muted">
        {vendorName}的回覆（Email、LINE、電話筆記都可以）
      </label>
      <textarea
        id={id}
        rows={4}
        value={text}
        disabled={saved}
        onChange={(e) => setText(e.target.value)}
        placeholder="把對方的回覆貼在這裡"
        className="resize-y rounded-lg border border-line-strong p-2.5 disabled:bg-[#F7EDE2]"
      />
      {saved ? (
        <p role="status" className="rounded-lg bg-[#E7F5EC] px-3 py-2 text-[13px] text-[#1E6B3A]">已記下回覆</p>
      ) : (
        <button
          type="button"
          disabled={!text.trim()}
          onClick={() => onSubmit(text.trim())}
          className="min-h-10 self-start rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover disabled:cursor-not-allowed disabled:bg-[#D9AEB3]"
        >
          記下回覆
        </button>
      )}
    </div>
  );
}
