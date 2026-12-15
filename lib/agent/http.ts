// 首頁 Agent 的 API（公關長與組員，M8；組員能用的工具與能操作的廠商在 chat.ts／tool-policy.ts 限制）。
//   POST /api/agent  { turns: [{ role: "user" | "assistant", content }] }  → { text, links }
// 對話還不存資料庫（第一版）：前端每次把目前的對話整段送來。

import { anthropic } from "@ai-sdk/anthropic";

import { getDb } from "../db/index.ts";
import { fail, json, memberGuard, modelFor } from "../events/http.ts";
import { readProfile } from "../onboarding/store.ts";
import { runAgent, type ChatTurn } from "./chat.ts";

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
  try {
    return json(await runAgent({ actor: { ...lead, name: profile?.displayName ?? "" }, model: club.model, agentModel, turns }));
  } catch (error) {
    if (error instanceof Error && error.name === "EventError") throw error;
    console.error("agent: 回答失敗", error instanceof Error ? error.name : "unknown");
    return fail(502, "Agent 暫時沒辦法回答，請稍後再試。");
  }
});
