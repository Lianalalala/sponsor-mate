"use client";

import { useId, useState } from "react";

import { Button, Callout, Card, Input } from "@/components/ui";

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
      <Card className="flex flex-col gap-1.5 p-4 text-table">
        <p className="font-medium text-text">{currentTitle.trim()}</p>
        <p className="text-text-muted">{formatDate(currentDate)}</p>
        <Callout tone="success">已儲存任務{demo && "（重新整理後就會消失）"}</Callout>
      </Card>
    );
  }

  return (
    <Card className="p-4 text-table">
      <form
        onSubmit={(e) => { e.preventDefault(); if (canSave) onSave(currentTitle.trim(), currentDate); }}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={titleId} className="font-medium text-text">任務</label>
          <Input
            id={titleId}
            value={currentTitle}
            onChange={(e) => setCurrentTitle(e.target.value)}
            placeholder="例如：跟指導老師回報贊助進度"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={dateId} className="font-medium text-text">日期</label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={dateId}
              type="date"
              value={currentDate}
              onChange={(e) => setCurrentDate(e.target.value)}
              className="w-auto"
            />
            {currentDate && <span className="text-text">{formatDate(currentDate)}</span>}
          </div>
          {date === null && <p className="text-caption text-orange-fg">沒看懂日期，請選一天。</p>}
        </div>
        <div>
          <Button type="submit" variant="primary" size="sm" disabled={!canSave}>
            儲存任務
          </Button>
        </div>
      </form>
    </Card>
  );
}
