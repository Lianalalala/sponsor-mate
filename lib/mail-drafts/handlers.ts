// 草稿 API 的流程（不含正式環境的相依；測試可以離線替換）：生成、修改、核准、重寫、送審、退回、讀卡片。寄送在 lib/mail-send-store/http.ts。
//   POST /api/mail-drafts/generate   { eventId, vendorId }      一次一家（前端逐家呼叫，避免單次請求太久）
//   POST /api/mail-drafts/save       { draftId, revision, subject, body }
//   POST /api/mail-drafts/approve    { draftId, revision }
//   POST /api/mail-drafts/regenerate { draftId, revision }      用試算表最新資料重寫成新版本（要重新核准）
//   POST /api/mail-drafts/submit     { draftId, revision }      M9：組員送公關長審核
//   POST /api/mail-drafts/reject     { draftId, revision, note } M9：公關長退回（附一句原因）
//   POST /api/mail-drafts/card       { draftId }                M9：讀一張信件卡片（待辦打開同一張卡片）
// 權限（M8）：公關長全部可以；組員只能操作分配給自己的「廠商×活動」，核准並寄出還要社團開了「組員可自行寄信」
// （lib/mail-drafts/access.ts）。Agent 沒有任何寄出、核准、送審的工具（D-038），這些只能由人按卡片上的按鈕。

import type { LanguageModel } from "ai";

import type { DraftCardData } from "../agent/cards.ts";
import type { Actor } from "../events/http.ts";
import { authorizeDraft, type DraftAccessDeps, type DraftAction } from "./access.ts";
import { cleanRejectNote } from "./review-text.ts";
import { DraftStoreError, type editDraftFn, type approveFn, type generateDraftFn, type regenerateDraftFn } from "./handler-types.ts";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, error: string) => json({ error }, status);

const EVENT_ID = /^E-\d+$/;
const VENDOR_ID = /^V-\d+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BAD_REQUEST = "資料格式不正確，請重新整理頁面再試。";

async function body(request: Request): Promise<Record<string, unknown> | null> {
  const value = await request.json().catch(() => null);
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

const draftRef = (b: Record<string, unknown> | null): { draftId: string; revision: number } | null =>
  b && typeof b.draftId === "string" && UUID.test(b.draftId) && Number.isInteger(b.revision) ? { draftId: b.draftId, revision: b.revision as number } : null;

/** 可以換掉的部分（測試用離線替身）；正式環境用下面的 realDraftDeps */
export interface DraftHandlerDeps {
  access(actor: Actor): DraftAccessDeps;
  model(clubId: string): Promise<LanguageModel>;
  generate: generateDraftFn;
  regenerate: regenerateDraftFn;
  edit: editDraftFn;
  approve: approveFn;
  submit(actor: Actor, draftId: string, revision: number): Promise<void>;
  reject(actor: Actor, draftId: string, revision: number, note: string): Promise<void>;
  card(actor: Actor, draftId: string): Promise<DraftCardData | null>;
  current(actor: Actor, draftId: string): Promise<{ subject: string; body: string; to: string[]; attachments: string[] } | null>;
}

type Guard = (handler: (request: Request, actor: Actor) => Promise<Response>, knownErrors?: (new (...args: never[]) => Error)[]) => (request: Request) => Promise<Response>;

/** wrap：正式環境是 memberGuard（來源、登入、成員，lib/mail-drafts/http.ts）；測試換成直接給定登入者的替身 */
export function createDraftHandlers(deps: DraftHandlerDeps, wrap: Guard) {
  const check = async (actor: Actor, target: { eventId: string; vendorId: string } | { draftId: string }, action: DraftAction) => {
    const access = await authorizeDraft(deps.access(actor), actor, target, action);
    return access.ok ? null : fail(access.status, access.message);
  };

  return {
    generate: wrap(async (request, actor) => {
      const b = await body(request);
      if (!b || typeof b.eventId !== "string" || !EVENT_ID.test(b.eventId) || typeof b.vendorId !== "string" || !VENDOR_ID.test(b.vendorId)) return fail(400, BAD_REQUEST);
      const denied = await check(actor, { eventId: b.eventId, vendorId: b.vendorId }, "edit");
      if (denied) return denied;
      try {
        return json(await deps.generate(actor, b.eventId, b.vendorId, await deps.model(actor.clubId)));
      } catch (error) {
        if (error instanceof Error && (error.name === "EventError" || error.name === "DraftStoreError")) throw error;
        console.error("mail-drafts: 生成失敗", error instanceof Error ? error.name : "unknown");
        return fail(502, "AI 暫時寫不出這封信，請稍後再試。");
      }
    }, [DraftStoreError]),

    save: wrap(async (request, actor) => {
      const b = await body(request);
      const ref = draftRef(b);
      if (!ref) return fail(400, BAD_REQUEST);
      const denied = await check(actor, ref, "edit");
      if (denied) return denied;
      const revision = await deps.edit(actor, ref.draftId, ref.revision, b!.subject, b!.body);
      return json({ ok: true, revision });
    }, [DraftStoreError]),

    approve: wrap(async (request, actor) => {
      const ref = draftRef(await body(request));
      if (!ref) return fail(400, BAD_REQUEST);
      const denied = await check(actor, ref, "send");
      if (denied) return denied;
      await deps.approve(actor, ref.draftId, ref.revision);
      return json({ ok: true });
    }, [DraftStoreError]),

    regenerate: wrap(async (request, actor) => {
      const ref = draftRef(await body(request));
      if (!ref) return fail(400, BAD_REQUEST);
      const denied = await check(actor, ref, "edit");
      if (denied) return denied;
      let revision: number;
      try {
        revision = await deps.regenerate(actor, ref.draftId, ref.revision, await deps.model(actor.clubId));
      } catch (error) {
        if (error instanceof Error && (error.name === "EventError" || error.name === "DraftStoreError")) throw error;
        console.error("mail-drafts: 重寫失敗", error instanceof Error ? error.name : "unknown");
        return fail(502, "AI 暫時寫不出這封信，請稍後再試。");
      }
      const draft = await deps.current(actor, ref.draftId);
      return json({ ok: true, revision, subject: draft?.subject ?? "", body: draft?.body ?? "", to: draft?.to ?? [], attachments: draft?.attachments ?? [] });
    }, [DraftStoreError]),

    submit: wrap(async (request, actor) => {
      const ref = draftRef(await body(request));
      if (!ref) return fail(400, BAD_REQUEST);
      const denied = await check(actor, ref, "submit");
      if (denied) return denied;
      await deps.submit(actor, ref.draftId, ref.revision);
      return json({ ok: true });
    }, [DraftStoreError]),

    reject: wrap(async (request, actor) => {
      const b = await body(request);
      const ref = draftRef(b);
      if (!ref) return fail(400, BAD_REQUEST);
      const denied = await check(actor, ref, "review");
      if (denied) return denied;
      const note = cleanRejectNote(b!.note);
      if (!note) return fail(400, "請寫一句退回的原因（200 字以內）。");
      await deps.reject(actor, ref.draftId, ref.revision, note);
      return json({ ok: true });
    }, [DraftStoreError]),

    card: wrap(async (request, actor) => {
      const b = await body(request);
      if (!b || typeof b.draftId !== "string" || !UUID.test(b.draftId)) return fail(400, BAD_REQUEST);
      const denied = await check(actor, { draftId: b.draftId }, "edit");
      if (denied) return denied;
      const card = await deps.card(actor, b.draftId);
      return card ? json({ card }) : fail(404, "找不到這封草稿，請重新整理。");
    }, [DraftStoreError]),
  };
}

