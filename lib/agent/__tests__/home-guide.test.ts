import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as homeEmpty from "../home-empty.ts";
import { fakeLink, fakeUi, loadTsx } from "./render-tsx.ts";

const mod = loadTsx<{ GuideCards: ComponentType<Record<string, unknown>>; ImportDoneNotice: ComponentType<Record<string, unknown>> }>(
  new URL("../../../components/assistant/home-guide.tsx", import.meta.url),
  { "next/link": fakeLink, "@/components/ui": fakeUi, "@/lib/agent/home-empty": homeEmpty },
);
const noop = () => {};
const guide = (vendors: unknown[] | null, events: { status: string }[] | null, skipped = false) =>
  renderToStaticMarkup(createElement(mod.GuideCards, { state: homeEmpty.homeEmptyState(vendors, events, skipped), onCreateEvent: noop }));

describe("首頁引導卡（離線 SSR）", () => {
  it("兩者皆空：建立活動＋匯入舊資料兩張卡，匯入卡有「可以略過」小字", () => {
    const html = guide([], []);
    assert.ok(html.includes("建立活動") && html.includes("上傳企劃書"));
    assert.ok(html.includes('href="/import"') && html.includes("匯入舊資料") && html.includes("沒有舊資料？可以略過"));
  });
  it("只有活動空：只有建立活動", () => {
    const html = guide([{ id: "V-1" }], []);
    assert.ok(html.includes("建立活動"));
    assert.ok(!html.includes("/import"));
  });
  it("只有廠商空：只有匯入舊資料", () => {
    const html = guide([], [{ status: "籌備中" }]);
    assert.ok(html.includes("匯入舊資料"));
    assert.ok(!html.includes("上傳企劃書"));
  });
  it("已略過匯入：匯入卡改成一行連結（沒有卡片說明）", () => {
    const html = guide([], [{ status: "籌備中" }], true);
    assert.ok(html.includes('href="/import"'));
    assert.ok(!html.includes("把歷屆廠商名單丟進來"));
  });
  it("都有資料或讀不到：不輸出任何東西", () => {
    assert.equal(guide([{ id: "V-1" }], [{ status: "籌備中" }]), "");
    assert.equal(guide(null, null), "");
  });
});

describe("匯入完成訊息（from=import）", () => {
  it("顯示家數與下一步，並有建立活動按鈕", () => {
    const html = renderToStaticMarkup(createElement(mod.ImportDoneNotice, { count: 32, onCreateEvent: noop }));
    assert.ok(html.includes("已匯入 32 家廠商。下一步：建立活動，才能開始寫邀約信。"));
    assert.match(html, /<button[^>]*>建立活動<\/button>/);
  });
});
