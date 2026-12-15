// POST /api/events 建立活動：簡介、合作需求以使用者送出的為準（F4）。AI 與寫入都用假的，不呼叫 AI、不連網路。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { handleCreateEvent, parseBriefEdited, type CreateEventDeps } from "./create-http.ts";
import type { EventInput } from "./input.ts";

const LEAD = { id: "u", email: "lead@example.com", clubId: "c" };
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

function formOf(fields: Record<string, string>) {
  const form = new FormData();
  form.set("proposal", new File([PDF], "企劃書.pdf", { type: "application/pdf" }));
  form.set("name", "耶誕晚會");
  form.set("date", "2026-12-24");
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
}

function fakes() {
  const calls = { ai: 0, written: [] as EventInput[] };
  const deps: CreateEventDeps<{ id: string }> = {
    readBrief: async () => {
      calls.ai += 1;
      return { summary: "AI 的簡介", needs: "AI 的合作需求" };
    },
    createEvent: async (_lead, input) => {
      calls.written.push({ ...input });
      return { id: "E-0001" };
    },
  };
  return { calls, deps };
}

describe("建立活動：使用者編輯過的簡介與合作需求不會被 AI 蓋掉", () => {
  it("使用者改過簡介、合作需求 → 寫入使用者的版本，不呼叫 AI", async () => {
    const { calls, deps } = fakes();
    const res = await handleCreateEvent(formOf({ summary: "我改過的簡介", needs: "我改過的需求", briefEdited: "true" }), LEAD, deps);
    assert.equal(res.status, 200);
    assert.equal(calls.ai, 0);
    assert.equal(calls.written[0].summary, "我改過的簡介");
    assert.equal(calls.written[0].needs, "我改過的需求");
  });

  it("只改了合作需求、簡介清空 → 照送出的寫入，簡介不被補回", async () => {
    const { calls, deps } = fakes();
    await handleCreateEvent(formOf({ summary: "", needs: "只要飲料贊助", briefEdited: "true" }), LEAD, deps);
    assert.equal(calls.ai, 0);
    assert.equal(calls.written[0].summary, "");
    assert.equal(calls.written[0].needs, "只要飲料贊助");
  });

  it("使用者故意清空兩欄 → 寫入空白，不呼叫 AI", async () => {
    const { calls, deps } = fakes();
    const res = await handleCreateEvent(formOf({ summary: "", needs: "", briefEdited: "true" }), LEAD, deps);
    assert.equal(res.status, 200);
    assert.equal(calls.ai, 0);
    assert.equal(calls.written[0].summary, "");
    assert.equal(calls.written[0].needs, "");
  });

  it("沒碰過、AI 先前有整理好內容 → 照送出的寫入，不再呼叫 AI", async () => {
    const { calls, deps } = fakes();
    await handleCreateEvent(formOf({ summary: "畫面上的簡介", needs: "畫面上的需求", briefEdited: "false" }), LEAD, deps);
    assert.equal(calls.ai, 0);
    assert.equal(calls.written[0].summary, "畫面上的簡介");
  });

  it("沒碰過、兩欄都空（AI 剛才沒讀到）→ 才請 AI 再讀一次", async () => {
    const { calls, deps } = fakes();
    await handleCreateEvent(formOf({ summary: "", needs: "", briefEdited: "false" }), LEAD, deps);
    assert.equal(calls.ai, 1);
    assert.equal(calls.written[0].summary, "AI 的簡介");
    assert.equal(calls.written[0].needs, "AI 的合作需求");
  });

  it("沒送旗標（舊版畫面）、兩欄都空 → 當成沒碰過，請 AI 讀", async () => {
    const { calls, deps } = fakes();
    await handleCreateEvent(formOf({}), LEAD, deps);
    assert.equal(calls.ai, 1);
  });

  it("AI 再讀失敗 → 先留空照樣建立", async () => {
    const { calls, deps } = fakes();
    deps.readBrief = async () => {
      calls.ai += 1;
      throw new Error("AI 掛了");
    };
    const originalError = console.error;
    console.error = () => {};
    try {
      const res = await handleCreateEvent(formOf({ briefEdited: "false" }), LEAD, deps);
      assert.equal(res.status, 200);
    } finally {
      console.error = originalError;
    }
    assert.equal(calls.ai, 1);
    assert.equal(calls.written[0].summary, "");
  });

  it("旗標是奇怪的值 → 400，不寫入也不呼叫 AI", async () => {
    for (const bad of ["1", "yes", "TRUE", " true", ""]) {
      const { calls, deps } = fakes();
      const res = await handleCreateEvent(formOf({ briefEdited: bad }), LEAD, deps);
      assert.equal(res.status, 400, `值「${bad}」應該擋下`);
      assert.equal(calls.ai, 0);
      assert.equal(calls.written.length, 0);
    }
  });
});

describe("parseBriefEdited：只收 true／false／沒送", () => {
  it("合法值", () => {
    assert.equal(parseBriefEdited("true"), true);
    assert.equal(parseBriefEdited("false"), false);
    assert.equal(parseBriefEdited(null), false);
  });
  it("檔案或其他字串都不收", () => {
    assert.equal(parseBriefEdited(new File([PDF], "x.pdf")), null);
    assert.equal(parseBriefEdited("on"), null);
  });
});
