// 首頁 Agent 的 API（公關長與組員，M8；組員能用的工具與能操作的廠商在 chat.ts／tool-policy.ts 限制）。
//   POST /api/agent  { turns: [{ role: "user" | "assistant", content }] }  → NDJSON 串流（text／step／done／error）
// 對話還不存資料庫（第一版）：前端每次把目前的對話整段送來。

import { anthropic } from "@ai-sdk/anthropic";

import { getDb } from "../db/index.ts";
import { fail, memberGuard, modelFor } from "../events/http.ts";
import { readProfile } from "../onboarding/store.ts";
import { runAgent, type ChatTurn } from "./chat.ts";
import type { AgentEvent } from "./steps.ts";

function parseTurns(value: unknown): ChatTurn[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 40) return null;
  const turns: ChatTurn[] = [];
  for (const item of value) {
    const t = item as Partial<ChatTurn> | null;
    if (!t || (t.role !== "user" && t.role !== "assistant") || typeof t.content !== "string" || !t.content.trim()) return null;
    turns.push({ role: t.role, content: t.content });
  }
  return turns.at(-1)?.role === "user" ? turns : null;
}

export const agentHandler = memberGuard(async (request, lead) => {
  const body = (await request.json().catch(() => null)) as { turns?: unknown } | null;
  const turns = parseTurns(body?.turns);
  if (!turns) return fail(400, "訊息格式不正確，請重新整理頁面再試。");
  const [club, profile] = await Promise.all([modelFor(lead.clubId), readProfile(getDb(), lead.id).catch(() => null)]);
  // 12/12：首頁 Agent 要判斷用哪個工具，Haiku 不夠可靠，社團還沒填 key 時改用我們的 Sonnet（AGENT_MODEL 可換）。
  // 寫邀約信仍用 club.model（D-035 預設）。社團有自己的 key 時照 D-035 用社團的。
  const agentModel = club.source === "ours" ? anthropic(process.env.AGENT_MODEL ?? "claude-sonnet-5-5") : club.model;
  // M6 P1：用串流回傳（一行一個 JSON：text／step／done／error），前端逐字顯示回答與工具步驟
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AgentEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        const reply = await runAgent({ actor: { ...lead, name: profile?.displayName ?? "" }, model: club.model, agentModel, turns, onEvent: send });
        send({ type: "done", reply });
      } catch (error) {
        const known = error instanceof Error && error.name === "EventError";
        if (!known) console.error("agent: 回答失敗", error instanceof Error ? error.name : "unknown");
        send({ type: "error", message: known ? (error as Error).message : "Agent 暫時沒辦法回答，請稍後再試。" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
});
