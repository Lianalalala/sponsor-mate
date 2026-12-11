"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";

// 共用的「公關小幫手」對話框：組員頁、之後的公關長頁都用這個。
// 這個元件只負責顯示對話和收打字；要回什麼、出現什麼卡片由使用的頁面決定，
// 卡片用 content 傳進來（例如 <MailCard />）。

export interface AssistantMessage {
  id: string;
  /** divider：置中的小提示，例如「下一件待辦」 */
  role: "user" | "assistant" | "divider";
  text: string;
  content?: ReactNode;
}

export interface AssistantPanelProps {
  messages: AssistantMessage[];
  onSend: (text: string) => void;
  /** 標題右邊的小標籤，例如「寄信需公關長核准」 */
  badge?: ReactNode;
  placeholder?: string;
  className?: string;
  /** 讓頁面可以把對話框捲進畫面（手機版小幫手在下面時用） */
  ref?: Ref<HTMLElement>;
}

export default function AssistantPanel({ messages, onSend, badge, placeholder, className = "", ref }: AssistantPanelProps) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  // 有新訊息就捲到最下面
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft("");
  }

  return (
    <aside ref={ref} aria-labelledby="assistant-heading" className={`flex min-w-0 flex-col rounded-xl border border-[#E3E6EA] bg-white ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-[#E3E6EA] px-5 py-4">
        <h2 id="assistant-heading" className="text-base font-bold">公關小幫手</h2>
        {badge}
      </div>

      <div role="log" aria-live="polite" aria-label="對話紀錄" className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-5">
        {messages.map((m) => {
          if (m.role === "divider") {
            return (
              <div key={m.id} className="self-center rounded-full bg-[#F0F1F3] px-2.5 py-1 text-xs text-[#3F4752]">
                {m.text}
              </div>
            );
          }
          if (m.role === "user") {
            return (
              <div key={m.id} className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-[#2952CC] px-3.5 py-2 text-white">
                {m.text}
              </div>
            );
          }
          return (
            <div key={m.id} className="flex max-w-full flex-col gap-2.5">
              <p className="max-w-[92%] leading-relaxed whitespace-pre-line">{m.text}</p>
              {m.content}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="flex gap-2 border-t border-[#E3E6EA] px-4 py-3.5">
        <label htmlFor="assistant-input" className="sr-only">輸入訊息</label>
        <input
          id="assistant-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder ?? "也可以直接打字，例如：催信 青禾便當"}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#C9CED6] px-3 text-[#1B1F24]"
        />
        <button type="submit" className="min-h-11 rounded-lg bg-[#1B1F24] px-4 font-semibold text-white hover:bg-[#3F4752]">
          送出
        </button>
      </form>
    </aside>
  );
}
