// 寄出 API（公關長按「寄出這一封」）。只能在伺服器端 import。
//   POST /api/mail-send  { draftId, revision, requestId }
// 順序：Better Auth 驗 Session → 交易 A 登記 → 蘇的 Gmail Adapter（領取 → Gmail 一次 → 交易 B）。
// Session id 從伺服器端 getSession() 拿，不接受前端傳；寄送權限在交易 A 裡用 Neon 重新查。

import { getAuth } from "../auth.ts";
import { getDb } from "../db/index.ts";
import { fail, guard, json } from "../events/http.ts";
import type { SendAttemptErrorCode } from "../mail-send/attempts.ts";
import { createRegisteredGmailAdapter, getClubDeliveryDependencies } from "../mail-send/delivery.ts";
import { driveAttachmentSource } from "./attachments.ts";
import { clubSenderSource, createNeonMailSendStore } from "./dispatch.ts";
import { loadSheetReference } from "./sheet-reference.ts";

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

export const sendHandler = guard(async (request, lead) => {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b.draftId !== "string" || !UUID.test(b.draftId) || !Number.isInteger(b.revision) ||
    typeof b.requestId !== "string" || !UUID.test(b.requestId)) {
    return fail(400, "資料格式不正確，請重新整理頁面再試。");
  }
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
  if (result.ok && result.value.status === "sent") return json({ status: "sent" });
  // 呼叫過 Gmail 之後結果不明：不能重寄，交給公關長到社團 Gmail 確認
  const latest = await store.readSendAttempt({ attemptId: reserved.value.id }, session);
  const status = latest.ok ? latest.value.status : "unknown";
  if (status === "failed") return fail(409, "這封信沒有寄出（Gmail 授權失效或草稿剛被改過）。請重新整理後再試。");
  return json({ status: "unknown" });
});
