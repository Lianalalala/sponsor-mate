// 寄出 API（公關長按「寄出這一封」）。只能在伺服器端 import。
//   POST /api/mail-send  { draftId, revision, requestId }
// 順序：Better Auth 驗 Session → 交易 A 登記 → 蘇的 Gmail Adapter（領取 → Gmail 一次 → 交易 B）。
// Session id 從伺服器端 getSession() 拿，不接受前端傳；寄送權限在交易 A 裡用 Neon 重新查。

import { after } from "next/server";

import { getAuth } from "../auth.ts";
import { getDb } from "../db/index.ts";
import { fail, guard, json, memberGuard } from "../events/http.ts";
import { authorizeDraft } from "../mail-drafts/access.ts";
import { dbDraftAccess } from "../mail-drafts/access-deps.ts";
import type { SendAttemptErrorCode } from "../mail-send/attempts.ts";
import { createGoogleMailWritebackWorker, createMailWritebackKickoff, createRegisteredGmailAdapter, getClubDeliveryDependencies } from "../mail-send/delivery.ts";
import { createNeonWritebackStore } from "./writeback.ts";
import { driveAttachmentSource } from "./attachments.ts";
import { clubSenderSource, createNeonMailSendStore } from "./dispatch.ts";
import { loadSheetReference } from "./sheet-reference.ts";
import { logSendError } from "./reserve.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 給公關長看的說明（固定文字，不含信件內容或錯誤細節） */
export const SEND_MESSAGE: Partial<Record<SendAttemptErrorCode, string>> = {
  access_denied: "你目前沒有寄信權限，請重新登入。",
  not_found: "找不到這封草稿，請重新整理。",
  version_conflict: "這封草稿剛剛被改過，請重新整理、重新核准後再寄。",
  guards: "這封信還沒核准，或廠商已要求停止聯絡，不能寄出。",
  pre_send: "寄前檢核沒過：收件人、廠商或活動資料跟社團試算表不一致（例如 Email 改過、企劃書換了版本）。請修改或重新生成草稿。",
  digest_mismatch: "草稿內容驗證失敗，請重新整理後再試。",
  quota_unconfirmed: "暫時無法確認今天的寄信額度，請稍後再試。",
  quota_full: "今天已經寄滿 30 封（含結果不明的信），明天再寄。",
  duplicate_request: "這次寄出已經送出過了，請重新整理看結果。",
  attempt_pending: "這封信正在寄送中，或上次結果不明。請先到社團 Gmail 的寄件備份確認，不要重寄。",
  already_sent: "這封信已經寄出過了。",
  unavailable: "暫時無法寄送，請稍後再試。",
};

// M9：組員也可以寄（社團開了「組員可自行寄信」、而且是分配給他的廠商）；交易 A 裡還會用 Neon 再查一次寄送權限
export const sendHandler = memberGuard(async (request, lead) => {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b.draftId !== "string" || !UUID.test(b.draftId) || !Number.isInteger(b.revision) ||
    typeof b.requestId !== "string" || !UUID.test(b.requestId)) {
    return fail(400, "資料格式不正確，請重新整理頁面再試。");
  }
  const access = await authorizeDraft(dbDraftAccess(getDb(), lead.clubId), lead, { draftId: b.draftId }, "send");
  if (!access.ok) return fail(access.status, access.message);
  const auth = await getAuth().api.getSession({ headers: request.headers });
  if (!auth) return fail(401, "請重新登入。");
  const session = { sessionId: auth.session.id };

  const db = getDb();
  const store = createNeonMailSendStore({ db, loadReference: loadSheetReference });
  const reserved = await store.reserveSendAttempt({ requestId: b.requestId, draftId: b.draftId, expectedRevision: String(b.revision) }, session);
  if (!reserved.ok) return fail(409, SEND_MESSAGE[reserved.code] ?? "不能寄出這封信。");

  const deps = getClubDeliveryDependencies();
  const adapter = createRegisteredGmailAdapter({
    store,
    getAccessToken: deps.getAccessToken,
    senderSource: clubSenderSource(db),
    attachments: driveAttachmentSource(db),
    fetcher: fetch,
  });
  const result = await adapter.sendRegisteredAttempt({ attemptId: reserved.value.id }, session);
  void lead;
  if (result.ok && result.value.status === "sent") {
    // 寄出成功：用 after() 在回應之後寫③④（D-033 12/12 補充③）。after() 不保證一定跑完，
    // 沒跑完的工作留在 mail_writeback_job（pending），之後可以重試；這裡失敗不影響「已寄出」。
    const writeback = createNeonWritebackStore(db);
    const kickoff = createMailWritebackKickoff({
      store: writeback,
      worker: createGoogleMailWritebackWorker({ store: writeback, getAccessToken: deps.getAccessToken, getSpreadsheetId: deps.getSpreadsheetId, fetcher: fetch }),
      schedule: (task) => after(task),
      report: (r) => { if (r.status !== "complete") console.error("mail-send: ④回寫結果", r.status, r.code ?? ""); },
    });
    await kickoff.afterSentCommit({ attemptId: reserved.value.id }, session).catch((error) => logSendError("④回寫（排程）", error));
    return json({ status: "sent" });
  }
  // 呼叫過 Gmail 之後結果不明：不能重寄，交給公關長到社團 Gmail 確認
  const latest = await store.readSendAttempt({ attemptId: reserved.value.id }, session);
  const status = latest.ok ? latest.value.status : "unknown";
  if (status === "failed") return fail(409, "這封信沒有寄出（Gmail 授權失效或草稿剛被改過）。請重新整理後再試。");
  return json({ status: "unknown" });
});

/**
 * ④回寫手動重試（D-033 12/12 補充③：after() 沒跑完的工作留在 pending，由公關長從介面重試）。
 *   POST /api/mail-send/writeback  { draftId }
 * 只重跑③④回寫，沒有任何 Gmail 補寄的路徑。曾經開始寫④的工作只會核對、不會再寫一次（蘇的 Worker 保證）。
 */
export const writebackRetryHandler = guard(async (request, lead) => {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b.draftId !== "string" || !UUID.test(b.draftId)) return fail(400, "資料格式不正確，請重新整理頁面再試。");
  const auth = await getAuth().api.getSession({ headers: request.headers });
  if (!auth) return fail(401, "請重新登入。");
  const session = { sessionId: auth.session.id };
  const db = getDb();
  const attempt = await db.selectFrom("mail_send_attempt").select("id")
    .where("club_id", "=", lead.clubId).where("draft_id", "=", b.draftId).where("status", "=", "sent").executeTakeFirst();
  if (!attempt) return fail(409, "這封信還沒有寄出紀錄。");
  const deps = getClubDeliveryDependencies();
  const writeback = createNeonWritebackStore(db);
  const worker = createGoogleMailWritebackWorker({ store: writeback, getAccessToken: deps.getAccessToken, getSpreadsheetId: deps.getSpreadsheetId, fetcher: fetch });
  // 手動重試要等結果：排程器直接執行，並等它跑完
  let running: Promise<void> | null = null;
  let outcome = "";
  const kickoff = createMailWritebackKickoff({
    store: writeback,
    worker: { writeSentAttempt: async (...args) => { const r = await worker.writeSentAttempt(...args); outcome = `${r.status}${r.code ? `:${r.code}` : ""}`; return r; } },
    schedule: (task) => { running = task(); },
  });
  const scheduled = await kickoff.retryWriteback({ attemptId: attempt.id }, session);
  if (running) await running;
  if (scheduled.status === "complete" || outcome === "complete") return json({ status: "complete" });
  console.error("mail-send: ④回寫重試沒有完成", scheduled.status, scheduled.code ?? "", outcome);
  return fail(409, outcome.startsWith("pending") ? "還沒寫進往來紀錄，請稍後再試。" : "寫進往來紀錄時發現資料對不上，需要人工檢查社團試算表③④。");
});
