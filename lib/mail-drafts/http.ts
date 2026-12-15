// 草稿 API：生成、修改、核准、重寫、送審、退回、讀卡片。寄送在 lib/mail-send-store/http.ts。
//   POST /api/mail-drafts/generate   { eventId, vendorId }      一次一家（前端逐家呼叫，避免單次請求太久）
//   POST /api/mail-drafts/save       { draftId, revision, subject, body }
//   POST /api/mail-drafts/approve    { draftId, revision }
//   POST /api/mail-drafts/regenerate { draftId, revision }      用試算表最新資料重寫成新版本（要重新核准）
//   POST /api/mail-drafts/submit     { draftId, revision }      M9：組員送公關長審核
//   POST /api/mail-drafts/reject     { draftId, revision, note } M9：公關長退回（附一句原因）
//   POST /api/mail-drafts/card       { draftId }                M9：讀一張信件卡片（待辦打開同一張卡片）
// 權限（M8）：公關長全部可以；組員只能操作分配給自己的「廠商×活動」，核准並寄出還要社團開了「組員可自行寄信」
// （lib/mail-drafts/access.ts）。Agent 沒有任何寄出、核准、送審的工具（D-038），這些只能由人按卡片上的按鈕。

import { loadDraftCards } from "../agent/cards.ts";
import { getDb } from "../db/index.ts";
import { memberGuard, modelFor } from "../events/http.ts";
import { listEvents } from "../events/service.ts";
import { dbDraftAccess } from "./access-deps.ts";
import { createDraftHandlers, type DraftHandlerDeps } from "./handlers.ts";
import { rejectDraft, submitDraft } from "./review-store.ts";
import { getDraft } from "./store.ts";
import { approve, editDraft, generateDraft, regenerateDraft } from "./service.ts";

export const realDraftDeps: DraftHandlerDeps = {
  access: (actor) => dbDraftAccess(getDb(), actor.clubId),
  model: async (clubId) => (await modelFor(clubId)).model,
  generate: generateDraft,
  regenerate: regenerateDraft,
  edit: editDraft,
  approve,
  submit: (actor, draftId, revision) => submitDraft(getDb(), { clubId: actor.clubId, draftId, revision, actor: actor.email }),
  reject: (actor, draftId, revision, note) => rejectDraft(getDb(), { clubId: actor.clubId, draftId, revision, actor: actor.email, note }),
  card: async (actor, draftId) => {
    const db = getDb();
    const target = await db.selectFrom("mail_draft").select("activity_id").where("id", "=", draftId).where("club_id", "=", actor.clubId).executeTakeFirst();
    if (!target) return null;
    const [events, club] = await Promise.all([
      listEvents(actor).catch(() => []),
      db.selectFrom("club").select("members_can_send").where("id", "=", actor.clubId).executeTakeFirst(),
    ]);
    const names = new Map(events.map((e) => [e.id, e.name]));
    const cards = await loadDraftCards(db, { clubId: actor.clubId, role: actor.role, membersCanSend: Boolean(club?.members_can_send) },
      new Map([[draftId, target.activity_id]]), (id) => names.get(id) ?? id);
    return cards[0] ?? null;
  },
  current: async (actor, draftId) => {
    const draft = await getDraft(getDb(), actor.clubId, draftId);
    return draft ? { subject: draft.subject, body: draft.body, to: [...draft.to], attachments: draft.attachments.map((a) => a.version ?? "") } : null;
  },
};

const handlers = createDraftHandlers(realDraftDeps, memberGuard);
export const generateHandler = handlers.generate;
export const saveHandler = handlers.save;
export const approveHandler = handlers.approve;
export const regenerateHandler = handlers.regenerate;
export const submitHandler = handlers.submit;
export const rejectHandler = handlers.reject;
export const cardHandler = handlers.card;
