// 草稿 API（公關長）：生成、修改、核准。寄送在下一步接蘇的寄信流程。
//   POST /api/mail-drafts/generate  { eventId, vendorId }      一次一家（前端逐家呼叫，避免單次請求太久）
//   POST /api/mail-drafts/save      { draftId, revision, subject, body }
//   POST /api/mail-drafts/approve   { draftId, revision }

import { fail, guard, json, modelFor } from "../events/http.ts";
import { DraftStoreError } from "./store.ts";
import { approve, editDraft, generateDraft } from "./service.ts";

const EVENT_ID = /^E-\d+$/;
const VENDOR_ID = /^V-\d+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function body(request: Request): Promise<Record<string, unknown> | null> {
  const value = await request.json().catch(() => null);
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

export const generateHandler = guard(async (request, lead) => {
  const b = await body(request);
  if (!b || typeof b.eventId !== "string" || !EVENT_ID.test(b.eventId) || typeof b.vendorId !== "string" || !VENDOR_ID.test(b.vendorId)) {
    return fail(400, "資料格式不正確，請重新整理頁面再試。");
  }
  const { model } = await modelFor(lead.clubId);
  try {
    return json(await generateDraft(lead, b.eventId, b.vendorId, model));
  } catch (error) {
    if (error instanceof Error && (error.name === "EventError" || error.name === "DraftStoreError")) throw error;
    console.error("mail-drafts: 生成失敗", error instanceof Error ? error.name : "unknown");
    return fail(502, "AI 暫時寫不出這封信，請稍後再試。");
  }
}, [DraftStoreError]);

export const saveHandler = guard(async (request, lead) => {
  const b = await body(request);
  if (!b || typeof b.draftId !== "string" || !UUID.test(b.draftId) || !Number.isInteger(b.revision)) return fail(400, "資料格式不正確，請重新整理頁面再試。");
  const revision = await editDraft(lead, b.draftId, b.revision as number, b.subject, b.body);
  return json({ ok: true, revision });
}, [DraftStoreError]);

export const approveHandler = guard(async (request, lead) => {
  const b = await body(request);
  if (!b || typeof b.draftId !== "string" || !UUID.test(b.draftId) || !Number.isInteger(b.revision)) return fail(400, "資料格式不正確，請重新整理頁面再試。");
  await approve(lead, b.draftId, b.revision as number);
  return json({ ok: true });
}, [DraftStoreError]);
