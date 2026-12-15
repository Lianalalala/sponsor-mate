"use client";

// 建立活動（GOAL-FIX F4）：活動頁和首頁 Agent 卡片共用同一個 EventForm；「活動簡介」「合作需求」可以修改。
// 這裡用 demo 模式直接顯示 AI 讀完企劃書後的欄位，按「建立活動」不會寫入。

import { IconEvent } from "@/components/ui";
import { EventForm } from "@/components/events/event-form";

import { PreviewSection, Screen } from "./frame";
import { usePreviewNotice } from "./guard";

const DEMO = {
  name: "示範大學 2027 春季迎新晚會",
  date: "2027-03-05",
  deadline: "2027-02-10",
  summary: "示範社團一年一度的迎新晚會，預計 300 位新生參加，有表演與攤位。",
  needs: "徵求飲料、點心贊助；提供攤位與舞台口播曝光。",
};

export default function EventsSection() {
  const notice = usePreviewNotice();
  return (
    <PreviewSection id="events" title="建立活動" description="活動頁和首頁 Agent 卡片用同一個表單；AI 整理的活動簡介與合作需求可以直接修改，寫入的是修改後的內容。">
      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label="活動頁：建立活動" title="活動" icon={<IconEvent />}>
          <EventForm onCreated={notice} demo={{ values: DEMO, onSubmit: notice }} />
        </Screen>
        <Screen label="首頁 Agent 卡片：同一個表單（小尺寸）" title="首頁" icon={<IconEvent />}>
          <EventForm size="sm" onCreated={notice} demo={{ values: { ...DEMO, summary: "", needs: "" }, onSubmit: notice }} />
        </Screen>
      </div>
    </PreviewSection>
  );
}
