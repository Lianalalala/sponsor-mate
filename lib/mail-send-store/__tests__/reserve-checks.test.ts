// 交易 A 的資料組法能不能通過蘇的 Preflight／checkAttemptReservation（離線，不連 Neon／Google）。
// 真的鎖、額度併發、unique index 在 scripts/db-check-mail.ts 用 Neon dev 測。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildReviewDraft } from "../../mail-drafts/compose.ts";
import { checkAttemptReservation } from "../../mail-send/attempt-checks.ts";
import type { AttemptTransactionSnapshot, CurrentAttemptActor } from "../../mail-send/attempts.ts";
import { checkMailSendPreflight } from "../../mail-send/preflight.ts";
import { serializeDraftVersion } from "../../mail-storage/version-envelope.ts";
import { buildSendReference, type SheetReference } from "../reference.ts";
import { approvedReviewFrom } from "../review.ts";

const CLUB = "11111111-1111-4111-8111-111111111111";
const DRAFT = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-12-12T04:00:00.000Z";
const LEAD = "lead@example.com";

function setup(change: { vendor?: Partial<NonNullable<SheetReference["vendor"]>>; event?: Partial<NonNullable<SheetReference["event"]>>; proposal?: boolean } = {}) {
  const proposal = change.proposal ?? true;
  const draft = buildReviewDraft({
    draftId: DRAFT, clubId: CLUB, revision: 1,
    vendor: { id: "V-0001", name: "全家便利商店", email: "pr@family.example.com" },
    event: { id: "E-0001", name: "2026 耶誕舞會", date: "2026-12-24" },
    proposal: proposal ? { fileId: "drive-file-1", version: "v1" } : null,
    subject: "邀請贊助 2026 耶誕舞會", body: "您好……",
  });
  const reference: SheetReference = {
    clubId: CLUB,
    vendor: { id: "V-0001", name: "全家便利商店", email: "pr@family.example.com", stopContact: false, ...change.vendor },
    event: {
      id: "E-0001", name: "2026 耶誕舞會", date: "2026-12-24", status: "招商中", proposalVersion: "v1",
      proposalFileId: proposal ? "drive-file-1" : null, ...change.event,
    },
  };
  const sha = (serializeDraftVersion(draft) as { ok: true; value: { sha256: string } }).value.sha256;
  const version = { clubId: CLUB, draftId: DRAFT, draftRevision: "1", sha256: sha };
  const review = approvedReviewFrom(draft, [{ action: "approve", actor: LEAD, createdAt: new Date("2026-12-12T03:00:00Z") }]);
  const { vendor, preSend } = buildSendReference(reference, draft);
  const actor: CurrentAttemptActor = { id: LEAD, clubId: CLUB, canSend: true, role: "pr_lead", canReadAttempts: true };
  const quota = (used: number) => ({ source: "mail_send_attempt" as const, clubId: CLUB, date: "2026-12-12", used, complete: true });
  const preflight = (used = 0, withReview: typeof review = review) =>
    checkMailSendPreflight({ source: "trusted_server", actor, draft, review: withReview, vendor, preSend, quota: quota(used), now: NOW });
  const snapshot = (over: Partial<AttemptTransactionSnapshot> = {}): AttemptTransactionSnapshot => ({
    source: "locked_transaction", actor, quota: quota(0), now: NOW,
    mail: { draft, review, currentVersion: version, approvedVersion: version, vendor, preSend },
    requestSeen: false, draftInFlight: false, draftAlreadySent: false, ...over,
  });
  const request = { requestId: "req-1", draftId: DRAFT, expectedRevision: "1" };
  return { draft, review, preflight, snapshot, request };
}

describe("交易 A：試算表資料組成的寄前檢核", () => {
  it("有企劃書附件、已核准：Preflight 與登記檢查都通過，binding 綁住版本與指紋", () => {
    const { preflight, snapshot, request } = setup();
    assert.equal(preflight().status, "prechecked");
    const checked = checkAttemptReservation(request, snapshot());
    assert.ok(checked.ok, JSON.stringify(checked));
    assert.equal(checked.value.quotaDate, "2026-12-12");
    assert.equal(checked.value.binding.draftRevision, "1");
    assert.match(checked.value.binding.sha256, /^[0-9a-f]{64}$/);
  });

  it("沒有企劃書的活動也能寄", () => {
    assert.equal(setup({ proposal: false }).preflight().status, "prechecked");
  });

  it("草稿生成時有帶窗口 ID（沒有的話寄前檢核會卡在「窗口未確認」）", () => {
    assert.equal(setup().draft.contactId, "V-0001");
  });

  it("①改成停止聯絡 → E01／E02 擋下", () => {
    const result = setup({ vendor: { stopContact: true } }).preflight();
    assert.deepEqual(result.status === "blocked" && result.reason, "guards");
  });

  it("①的 Email 改了、跟草稿收件人不同 → 寄前檢核擋下", () => {
    const result = setup({ vendor: { email: "new@family.example.com" } }).preflight();
    assert.deepEqual(result.status === "blocked" && result.reason, "pre_send");
  });

  it("②企劃書換成新版本 → 附件版本不符，擋下", () => {
    const result = setup({ event: { proposalVersion: "v2" } }).preflight();
    assert.deepEqual(result.status === "blocked" && result.reason, "pre_send");
  });

  it("活動已改成「歷史」→ 擋下", () => {
    const result = setup({ event: { status: "歷史" } }).preflight();
    assert.deepEqual(result.status === "blocked" && result.reason, "pre_send");
  });

  it("沒有核准紀錄 → E01 擋下", () => {
    const s = setup();
    assert.equal(approvedReviewFrom(s.draft, []), null);
    const result = s.preflight(0, null);
    assert.deepEqual(result.status === "blocked" && result.reason, "guards");
  });

  it("核准之後又被退回 → 不算核准", () => {
    const { draft } = setup();
    assert.equal(approvedReviewFrom(draft, [
      { action: "approve", actor: LEAD, createdAt: new Date("2026-12-12T03:00:00Z") },
      { action: "reject", actor: LEAD, createdAt: new Date("2026-12-12T03:01:00Z") },
    ]), null);
  });

  it("今天已占 30 封（含 unknown）→ 額度已滿", () => {
    const result = setup().preflight(30);
    assert.deepEqual(result.status === "blocked" && result.reason, "quota");
  });

  it("同一封已有寄送中／結果不明 → attempt_pending；同 requestId → duplicate_request；已寄出 → already_sent", () => {
    const { snapshot, request } = setup();
    assert.deepEqual(checkAttemptReservation(request, snapshot({ draftInFlight: true })), { ok: false, code: "attempt_pending" });
    assert.deepEqual(checkAttemptReservation(request, snapshot({ requestSeen: true })), { ok: false, code: "duplicate_request" });
    assert.deepEqual(checkAttemptReservation(request, snapshot({ draftAlreadySent: true })), { ok: false, code: "already_sent" });
  });

  it("前端帶的版本不是目前版本 → version_conflict", () => {
    const { snapshot, request } = setup();
    assert.deepEqual(checkAttemptReservation({ ...request, expectedRevision: "2" }, snapshot()), { ok: false, code: "version_conflict" });
  });

  it("試算表資料屬於別的社團 → 不採用（廠商、活動都當成找不到）", () => {
    const { draft } = setup();
    const built = buildSendReference({ clubId: "other", vendor: null, event: null }, draft);
    assert.equal(built.vendor, null);
    assert.equal(built.preSend.references, null);
  });
});
