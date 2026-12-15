"use client";

import { useId } from "react";

import { GuideCards, ImportDoneNotice } from "@/components/assistant/home-guide";
import { Button, IconCheck, IconClose, IconHome, IconSend, SectionLabel, Spinner } from "@/components/ui";
import type { StepView } from "@/lib/agent/stream-parse";
import type { SummaryChip } from "@/lib/tasks/summary";

import { LEAD, LEAD_CHIPS } from "./data";
import { PreviewSection, Screen } from "./frame";
import { usePreviewNotice } from "./guard";

// 首頁（M6）：引導卡、匯入完成訊息用真正的元件（components/assistant/home-guide.tsx）；
// 對話框本體（app/(app)/dashboard/agent-panel.tsx）會讀 sessionStorage、呼叫 /api/agent，這裡照它的樣式畫靜態版本。

const SUGGESTIONS = ["這學期有哪些活動？", "有哪些已核准、還沒寄出的邀約信？", "幫最近的活動寫邀約信給還沒聯絡的廠商", "把還沒分配的廠商平均分給大家", "今天還能寄幾封信？"];

const GREETING = `午安，${LEAD.name}。今天要處理什麼？`;

/** 輸入框（同 agent-panel 的樣式；唯讀） */
function AgentInput({ rows = 3 }: { rows?: number }) {
  const id = useId();
  return (
    <form onSubmit={(e) => e.preventDefault()} className="rounded-card border border-border bg-canvas px-3 pt-2.5 pb-2 shadow-sm">
      <label className="sr-only" htmlFor={id}>跟 Agent 說要做什麼</label>
      <textarea
        id={id}
        readOnly
        rows={rows}
        placeholder="跟 Agent 說要做什麼，例如：幫耶誕舞會寫邀約信給全家"
        className="block w-full resize-none bg-transparent text-body leading-relaxed text-text outline-none placeholder:text-text-faint"
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-caption text-text-faint">Enter 送出・Shift＋Enter 換行</span>
        <Button type="submit" variant="primary" size="sm" icon={<IconSend size={12} />} disabled>送出</Button>
      </div>
    </form>
  );
}

/** 今日摘要（同 agent-panel 的 SummaryChips；數字由 lib/tasks/summary.ts 算） */
function SummaryChips({ chips }: { chips: SummaryChip[] }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5" aria-label="今日摘要">
      <span className="text-caption text-text-faint">今天</span>
      {chips.map((c) => (
        <button key={c.key} type="button" className="inline-flex h-6 items-center rounded-control border border-border bg-canvas px-2 text-caption tabular-nums text-text-muted hover:border-border-strong hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
          {c.label}
        </button>
      ))}
    </div>
  );
}

/** Agent 的步驟（同 agent-panel 的 Steps） */
function Steps({ steps }: { steps: StepView[] }) {
  return (
    <ul className="space-y-1 rounded-control border border-border bg-surface px-3 py-2 text-table text-text-muted" aria-label="Agent 的步驟">
      {steps.map((s) => (
        <li key={s.id} className="flex items-center gap-2">
          {s.state === "running" ? <Spinner /> : s.state === "done" ? <IconCheck size={12} className="text-green-dot" /> : <IconClose size={12} className="text-red-dot" />}
          <span className={s.state === "running" ? "text-text" : undefined}>{s.label}{s.state === "running" ? "…" : ""}</span>
        </li>
      ))}
    </ul>
  );
}

const STREAM_STEPS: StepView[] = [
  { id: "s1", state: "done", label: "查詢活動（2 個）" },
  { id: "s2", state: "done", label: "查詢廠商名單（12 家）" },
  { id: "s3", state: "done", label: "擬第 1／5 封邀約信" },
  { id: "s4", state: "running", label: "擬第 2／5 封邀約信" },
];

export default function HomeSection() {
  const notice = usePreviewNotice();
  return (
    <PreviewSection id="home" title="首頁" description="跟 Agent 對話的那一頁。新使用者引導、匯入完成訊息、今日摘要、串流中的工具步驟。">
      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label="新使用者：輸入框下方兩張引導卡" title="首頁" icon={<IconHome />}>
          <div className="mx-auto max-w-3xl pt-6">
            <h2 className="mb-4 text-display font-semibold text-text">{GREETING}</h2>
            <AgentInput />
            <div className="mt-6">
              <div className="mb-6">
                <GuideCards state={{ showImport: true, showCreateEvent: true, importAsLink: false }} onCreateEvent={notice} />
              </div>
              <SectionLabel className="mb-2">可以這樣問</SectionLabel>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => <Button key={s} variant="secondary" size="sm" className="rounded-full">{s}</Button>)}
              </div>
              <p className="mt-6 text-caption text-text-faint">Agent 可以查資料、幫你寫邀約信草稿；每一封信都要由你在卡片上確認後才會寄出或送審。</p>
            </div>
          </div>
        </Screen>

        <div className="flex flex-col gap-6">
          <Screen label="匯入完成導回首頁（?from=import&created=128）" title="首頁" icon={<IconHome />}>
            <div className="mx-auto max-w-3xl pt-2">
              <h2 className="mb-4 text-display font-semibold text-text">{GREETING}</h2>
              <div className="mb-4"><ImportDoneNotice count={128} onCreateEvent={notice} /></div>
              <AgentInput rows={2} />
              <div className="mt-4">
                <GuideCards state={{ showImport: false, showCreateEvent: true, importAsLink: false }} onCreateEvent={notice} />
              </div>
            </div>
          </Screen>

          <Screen label="已略過匯入：匯入卡改成一行連結">
            <GuideCards state={{ showImport: true, showCreateEvent: true, importAsLink: true }} onCreateEvent={notice} />
          </Screen>
        </div>
      </div>

      <Screen label="對話中：今日摘要＋串流中的工具步驟" title="首頁" icon={<IconHome />}>
        <div className="mx-auto flex max-w-3xl flex-col pt-2">
          <ol className="space-y-5 pb-6">
            <li className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-card bg-subtle px-3 py-2 text-body text-text">幫耶誕舞會寫邀約信給分配給我、還沒聯絡的廠商</p>
            </li>
            <li className="space-y-3" aria-live="polite">
              <Steps steps={STREAM_STEPS} />
              <p className="whitespace-pre-wrap text-body leading-relaxed text-text">
                耶誕舞會分配給你、還沒寄出的廠商有 5 家。我先依活動企劃書擬好前兩封，每一封都會出現在卡片上，
                <span className="animate-pulse text-text-faint">▍</span>
              </p>
            </li>
          </ol>
          <div className="border-t border-border pt-3">
            <SummaryChips chips={LEAD_CHIPS} />
            <AgentInput rows={2} />
          </div>
        </div>
      </Screen>
    </PreviewSection>
  );
}
