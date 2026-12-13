"use client";

import { useId, useState } from "react";

// 任務卡：小幫手把一句話整理成任務，日期由程式算好（lib/lead-page/task-date.ts）。
// 公關長可以改標題和日期，按「儲存任務」才算建立；在那之前什麼都不會存。

export interface TaskCardProps {
  title: string;
  /** YYYY-MM-DD；算不出來時是 null，讓使用者自己選 */
  date: string | null;
  /** 顯示日期的方式，例如「12/9（三）」 */
  formatDate: (date: string) => string;
  saved: boolean;
  onSave: (title: string, date: string) => void;
  demo?: boolean;
}

export default function TaskCard({ title, date, formatDate, saved, onSave, demo = false }: TaskCardProps) {
  const [currentTitle, setCurrentTitle] = useState(title);
  const [currentDate, setCurrentDate] = useState(date ?? "");
  const titleId = useId();
  const dateId = useId();
  const canSave = currentTitle.trim() !== "" && currentDate !== "";

  if (saved) {
    return (
      <div className="flex flex-col gap-1.5 rounded-xl border border-line-strong bg-field p-4 text-[13px]">
        <p className="font-semibold">{currentTitle.trim()}</p>
        <p className="text-ink-muted">{formatDate(currentDate)}</p>
        <p role="status" className="rounded-lg bg-[#E7F5EC] px-3 py-2 text-[#1E6B3A]">
          已儲存任務{demo && "（示意：重新整理後就會消失）"}
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (canSave) onSave(currentTitle.trim(), currentDate); }}
      className="flex flex-col gap-2.5 rounded-xl border border-line-strong bg-field p-4 text-[13px]"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={titleId} className="text-ink-muted">任務</label>
        <input
          id={titleId}
          value={currentTitle}
          onChange={(e) => setCurrentTitle(e.target.value)}
          placeholder="例如：跟指導老師回報贊助進度"
          className="min-h-10 rounded-lg border border-line-strong bg-white px-2.5"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={dateId} className="text-ink-muted">日期</label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={dateId}
            type="date"
            value={currentDate}
            onChange={(e) => setCurrentDate(e.target.value)}
            className="min-h-10 rounded-lg border border-line-strong bg-white px-2.5"
          />
          {currentDate && <span className="text-ink">{formatDate(currentDate)}</span>}
        </div>
        {date === null && <p className="text-xs text-[#8A5A00]">沒看懂日期，請選一天。</p>}
      </div>
      <div>
        <button
          type="submit"
          disabled={!canSave}
          className="min-h-10 rounded-lg bg-rose-strong px-3.5 font-semibold text-white hover:bg-rose-hover disabled:cursor-not-allowed disabled:bg-[#D9AEB3]"
        >
          儲存任務
        </button>
      </div>
    </form>
  );
}
