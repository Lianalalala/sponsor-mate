// 活動的 API（表單用）。Agent 之後呼叫同一份 service，不走這裡。只能在伺服器端 import。
//   POST /api/events/read-proposal  讀企劃書，回傳 AI 整理的名稱、日期、簡介、合作需求（不寫入）
//   POST /api/events                建立活動：上傳企劃書到社團雲端、寫一列到②
//   POST /api/events/status         改活動狀態
//   POST /api/events/update         編輯活動（可附新版企劃書）
// 權限：檢查請求來源、登入、公關長；錯誤只回固定訊息。

import { readClubConnectConfig } from "../club-connect/deps.ts";
import { getClubModel } from "../ai/model.ts";
import { getCurrentUser } from "../current-member.ts";
import type { MemberRole } from "../members.ts";
import { NEW_EVENT_STATUSES, checkProposalFile, validateEventInput, type EventStatus } from "./input.ts";
import { readProposal } from "./proposal-ai.ts";
import { createEvent, EventError, updateEvent, updateEventStatus, type Lead } from "./service.ts";

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const fail = (status: number, error: string) => json({ error }, status);

/** 登入者（公關長或組員）；組員能做的事由各 API 再檢查（例如只能操作分配給自己的廠商） */
export interface Actor extends Lead {
  role: MemberRole;
}

async function actorOf(request: Request, allowMember: boolean): Promise<Actor | Response> {
  const config = readClubConnectConfig();
  if (!config) return fail(503, "系統還沒設定好，請聯絡專案開發者。");
  const origin = request.headers.get("origin");
  const sameOrigin = origin ? origin === new URL(config.baseUrl).origin : request.headers.get("sec-fetch-site") === "same-origin";
  if (!sameOrigin) return fail(403, "這次的請求無效，請重新整理頁面再試。");
  const user = await getCurrentUser(request.headers);
  if (!user) return fail(401, "請先登入。");
  if (!user.clubId || !user.role) return fail(403, "你不在這個社團的成員名單裡，請聯絡公關長。");
  if (user.role !== "pr_lead" && !allowMember) return fail(403, "只有公關長可以建立和修改活動。");
  return { id: user.id, email: user.email, clubId: user.clubId, role: user.role };
}

async function proposalFrom(form: FormData): Promise<{ fileName: string; bytes: Uint8Array } | string> {
  const file = form.get("proposal");
  if (!(file instanceof File)) return "請上傳企劃書";
  const bytes = new Uint8Array(await file.arrayBuffer());
  return checkProposalFile(file.name, bytes) ?? { fileName: file.name, bytes };
}

/** 社團 AI key 的資料表還沒建（D-035），先一律用我們的 key */
export const modelFor = (clubId: string) =>
  getClubModel(clubId, {
    loadClubKey: async () => null,
    getEncryptionKey: () => Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? "", "base64"),
  });

type KnownErrors = (new (...args: never[]) => Error)[];

function wrap<A extends Lead>(resolve: (request: Request) => Promise<A | Response>, handler: (request: Request, actor: A) => Promise<Response>, knownErrors: KnownErrors) {
  return async (request: Request) => {
    try {
      const actor = await resolve(request);
      if (actor instanceof Response) return actor;
      return await handler(request, actor);
    } catch (error) {
      if (error instanceof EventError || knownErrors.some((E) => error instanceof E)) return fail(400, (error as Error).message);
      // 本機開發時多印訊息方便除錯；部署後只記錯誤類型，不記內容
      const detail = process.env.NODE_ENV === "production" ? "" : error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
      console.error("events: 意外錯誤", error instanceof Error ? error.name : "unknown", detail);
      return fail(500, "處理時發生錯誤，請再試一次。");
    }
  };
}

/** 檢查來源、登入、公關長；EventError 的訊息直接給使用者看，其他錯誤只回固定訊息 */
export function guard(handler: (request: Request, lead: Lead) => Promise<Response>, knownErrors: KnownErrors = []) {
  return wrap<Actor>((request) => actorOf(request, false), (request, actor) => handler(request, { id: actor.id, email: actor.email, clubId: actor.clubId }), knownErrors);
}

/**
 * M8：公關長和組員都能呼叫（首頁 Agent、草稿、寄信）。handler 拿到 role，
 * 組員能做的事要在 handler 裡再檢查（lib/mail-drafts/access.ts），不能只靠前端或 prompt。
 */
export function memberGuard(handler: (request: Request, actor: Actor) => Promise<Response>, knownErrors: KnownErrors = []) {
  return wrap<Actor>((request) => actorOf(request, true), handler, knownErrors);
}

export const readProposalHandler = guard(async (request, lead) => {
  const proposal = await proposalFrom(await request.formData());
  if (typeof proposal === "string") return fail(400, proposal);
  const { model } = await modelFor(lead.clubId);
  try {
    return json(await readProposal(model, proposal.bytes));
  } catch {
    console.error("events: AI 讀企劃書失敗");
    return fail(502, "AI 暫時讀不了這份企劃書，可以自己填活動簡介和合作需求。");
  }
});

export const createEventHandler = guard(async (request, lead) => {
  const form = await request.formData();
  const proposal = await proposalFrom(form);
  if (typeof proposal === "string") return fail(400, proposal);
  const checked = validateEventInput(Object.fromEntries(["name", "date", "deadline", "status", "summary", "needs", "folderPath"].map((k) => [k, form.get(k)])));
  if (!checked.ok) return fail(400, checked.message);
  const input = checked.input;
  // 活動簡介、合作需求由 AI 讀企劃書整理，不讓人填（12/11）；上傳時沒讀成功就在這裡再讀一次，失敗就先留空
  if (!input.summary && !input.needs) {
    try {
      const facts = await readProposal((await modelFor(lead.clubId)).model, proposal.bytes);
      input.summary = facts.summary.slice(0, 2000);
      input.needs = facts.needs.slice(0, 2000);
    } catch {
      console.error("events: 建立時 AI 讀企劃書失敗，簡介與合作需求先留空");
    }
  }
  const created = await createEvent(lead, input, proposal);
  return json({ ok: true, event: created });
});

export const updateStatusHandler = guard(async (request, lead) => {
  const body = await request.json().catch(() => null);
  const eventId = body?.eventId;
  const status = body?.status;
  if (typeof eventId !== "string" || !/^E-\d+$/.test(eventId) || !(NEW_EVENT_STATUSES as readonly string[]).includes(status)) {
    return fail(400, "資料格式不正確，請重新整理頁面再試。");
  }
  await updateEventStatus(lead, eventId, status as EventStatus);
  return json({ ok: true });
});

export const updateEventHandler = guard(async (request, lead) => {
  const form = await request.formData();
  const eventId = form.get("eventId");
  if (typeof eventId !== "string" || !/^E-\d+$/.test(eventId)) return fail(400, "資料格式不正確，請重新整理頁面再試。");
  // 沿用建立活動的檢查（狀態不在這裡改，固定帶一個合法值讓檢查通過）
  const checked = validateEventInput({
    ...Object.fromEntries(["name", "date", "deadline", "summary", "needs"].map((k) => [k, form.get(k)])),
    status: "籌備中",
  });
  if (!checked.ok) return fail(400, checked.message);
  let proposal: { bytes: Uint8Array } | null = null;
  if (form.get("proposal") instanceof File) {
    const read = await proposalFrom(form);
    if (typeof read === "string") return fail(400, read);
    proposal = read;
  }
  const { name, date, deadline, summary, needs } = checked.input;
  const result = await updateEvent(lead, eventId, { name, date, deadline, summary, needs }, proposal);
  return json({ ok: true, ...result });
});
