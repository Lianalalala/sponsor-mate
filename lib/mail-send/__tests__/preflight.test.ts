import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { approveReview, reconcileReview, submitForReview } from "../../mail-review/index.ts";
import type { MailRecord } from "../../rules/index.ts";
import { evaluateSendGuards, type SendGuardInput } from "../guards.ts";
import { checkMailSendPreflight, type MailSendPreflightInput, type MailSendPreflightReason } from "../preflight.ts";
import { mailFixture, type Mutable } from "./helpers/mail-fixture.ts";

const NOW = "2026-12-01T10:02:00+08:00";
const actor = { id: "reviewer-a", clubId: "club-a", canSubmitForReview: true, canApprove: true, canSend: true };

function fixture(approval: "missing" | "pending" | "approved" = "approved"): Mutable<MailSendPreflightInput> {
  const mail = mailFixture();
  if (approval !== "missing") {
    const submitted = submitForReview(mail.draft, actor, "2026-12-01T10:00:00+08:00");
    assert.ok(submitted.ok);
    if (approval === "approved") {
      const approved = approveReview(submitted.review, mail.draft, actor, "2026-12-01T10:01:00+08:00");
      assert.ok(approved.ok);
      mail.review = structuredClone(approved.review) as Mutable<typeof approved.review>;
    } else mail.review = structuredClone(submitted.review) as Mutable<typeof submitted.review>;
  }
  return structuredClone({
    source: mail.source, actor, draft: mail.draft, review: mail.review, vendor: mail.vendor,
    preSend: mail.preSend, history: { ...mail.historyScope, records: mail.history }, now: NOW,
  });
}

function blocked(input: MailSendPreflightInput, reason?: MailSendPreflightReason) {
  const result = checkMailSendPreflight(input);
  assert.equal(result.status, "blocked");
  assert.ok(result.status === "blocked");
  assert.deepEqual(Object.keys(result).sort(), ["reason", "scope", "status"]);
  assert.equal(result.scope, "before_atomic_reservation");
  if (reason) assert.equal(result.reason, reason);
  assert.ok(Object.isFrozen(result));
  return result;
}

function history(index = 0): MailRecord {
  return { id: `history-${index}`, clubId: "club-a", correspondenceId: "relation-a", eventId: "event-a",
    direction: "寄出", kind: "首次邀約", status: "成功", sentAt: "2026-12-01T09:00:00+08:00",
    gmailMessageId: `fixture-history-${index}` };
}

describe("共用寄信 Preflight（只做 Neon 原子交易前的預檢）", () => {
  for (const state of ["missing", "pending"] as const) {
    it(`沒有有效逐封核准時阻擋：${state}`, () => { blocked(fixture(state), "guards"); });
  }

  for (const [label, mutate] of [
    ["revision", (i) => { i.draft.revision = "draft-v2"; }],
    ["body without revision change", (i) => { i.draft.body += "changed"; }],
    ["subject", (i) => { i.draft.subject += "changed"; }],
    ["recipient", (i) => { i.draft.to = ["other@example.invalid"]; }],
    ["attachments", (i) => { i.draft.attachments[0].version = "v2"; }],
    ["links", (i) => { i.draft.links[0].resourceVersion = "v2"; }],
  ] satisfies [string, (i: Mutable<MailSendPreflightInput>) => void][]) {
    it(`核准後修改不能沿用舊核准：${label}`, () => {
      const input = fixture(); mutate(input); blocked(input, "guards");
    });
  }

  it("已保存的失效審核，即使還原舊文字也不能通過；Preflight 不代替 DAL 保存", () => {
    const input = fixture(); const original = structuredClone(input.draft);
    input.draft.body += "changed";
    const invalidated = reconcileReview(input.review!, input.draft);
    assert.ok(invalidated.ok);
    input.review = structuredClone(invalidated.review) as Mutable<typeof invalidated.review>;
    input.draft = original;
    blocked(input, "guards");
    assert.equal(input.review.status, "invalidated");
  });

  for (const state of [true, null, "unknown"] as const) {
    it(`停止聯絡或主檔未知時阻擋：${state}`, () => {
      const input = fixture();
      if (state === "unknown") input.vendor!.stopContact.status = "unknown";
      else input.vendor!.stopContact.value = state;
      blocked(input, "guards");
    });
  }

  for (const [label, mutate] of [
    ["attachment version", (i) => { i.preSend.policy.attachments.expected.value![0].version = "v2"; }],
    ["unknown attachment policy", (i) => { i.preSend.policy.attachments.requirement = "unknown"; }],
    ["missing link evidence", (i) => { i.preSend.evidence = null; }],
    ["untrusted link evidence", (i) => { i.preSend.evidence!.source = "untrusted"; }],
    ["stale link evidence", (i) => { i.preSend.evidence!.links[0].referenceRevision = "old"; }],
    ["broken link", (i) => { i.preSend.evidence!.links[0].availability = "broken"; }],
    ["denied access", (i) => { i.preSend.evidence!.links[0].access = "denied"; }],
    ["unknown recipient", (i) => { i.preSend.references!.contact.status = "unknown"; }],
    ["wrong vendor reference", (i) => { i.preSend.references!.vendor.value!.id = "other-vendor"; }],
    ["wrong event reference", (i) => { i.preSend.references!.event.value!.id = "other-event"; }],
  ] satisfies [string, (i: Mutable<MailSendPreflightInput>) => void][]) {
    it(`逐封核准不能跳過 checkPreSend：${label}`, () => {
      const input = fixture(); mutate(input); blocked(input, "pre_send");
    });
  }

  it("每日 29 封可預檢，30 封阻擋；仍不占用額度", () => {
    const input = fixture(); input.history.records = Array.from({ length: 29 }, (_, n) => history(n));
    assert.equal(checkMailSendPreflight(input).status, "prechecked");
    input.history.records.push(history(29));
    blocked(input, "quota"); assert.equal(input.history.records.length, 30);
  });

  it("每日額度沿用台灣日期；UTC 前一天的紀錄仍計入台灣當日", () => {
    const input = fixture(); input.now = "2026-12-02T00:30:00+08:00";
    input.history.records = Array.from({ length: 30 }, (_, n) => ({ ...history(n), sentAt: "2026-12-01T16:00:00Z" }));
    blocked(input, "quota");
  });

  it("歷史有 unknown 或無效成功證據時保守阻擋", () => {
    for (const status of ["待確認", "寄送中", "成功"] as const) {
      const input = fixture(); input.history.records = [{ ...history(), status, gmailMessageId: null }];
      blocked(input, "quota");
    }
  });

  it("目前時間未知不能通過額度初檢", () => {
    const input = fixture(); input.now = "invalid"; blocked(input, "quota");
  });

  for (const [label, mutate] of [
    ["not signed in", (i) => { i.actor = null; }],
    ["missing permission", (i) => { i.actor!.canSend = false; }],
    ["foreign actor", (i) => { i.actor!.clubId = "club-b"; }],
    ["foreign vendor", (i) => { i.vendor!.clubId = "club-b"; }],
    ["foreign review", (i) => { i.review!.snapshot.clubId = "club-b"; }],
    ["missing vendor", (i) => { i.vendor = null; }],
  ] satisfies [string, (i: Mutable<MailSendPreflightInput>) => void][]) {
    it(`可信身分或社團資料缺失、不符時阻擋：${label}`, () => {
      const input = fixture(); mutate(input); blocked(input, "guards");
    });
  }

  it("來源未確認、缺失、資料讀取不完整或形狀錯誤時 fail closed", () => {
    blocked(null as unknown as MailSendPreflightInput, "invalid_input");
    blocked({ ...fixture(), source: "untrusted" }, "untrusted_source");
    const missingSource = fixture(); delete (missingSource as Partial<Mutable<MailSendPreflightInput>>).source;
    blocked(missingSource, "untrusted_source");
    for (const history of [undefined, { clubId: "club-b", completeness: "complete", records: [] },
      { clubId: "club-a", completeness: "unknown", records: [] },
      { clubId: "club-a", completeness: "complete", records: null },
      { clubId: "club-a", completeness: "complete", records: [{ clubId: "club-b" }] },
      { clubId: "club-a", completeness: "complete", records: new Array(1) }]) {
      blocked({ ...fixture(), history } as MailSendPreflightInput, "history_unconfirmed");
    }
  });

  it("原始例外及內容不進入錯誤結果", () => {
    const input = fixture();
    Object.defineProperty(input, "preSend", { get() { throw new Error("private body contact@example.invalid secret"); } });
    assert.deepEqual(blocked(input), {
      status: "blocked", scope: "before_atomic_reservation", reason: "dependency_or_check_failed",
    });
  });

  it("只回 prechecked 與最小綁定，不回 canSend、核准快照、寄件內容或可重放許可", () => {
    const input = fixture(); const before = structuredClone(input);
    const result = checkMailSendPreflight(input);
    assert.deepEqual(result, { status: "prechecked", scope: "before_atomic_reservation", binding: {
      clubId: "club-a", draftId: "draft-a", draftRevision: "draft-v1", vendorId: "vendor-a",
      vendorRevision: "vendor-v1", actorId: actor.id, eventId: "event-a", referenceRevision: "reference-v1",
    } });
    assert.ok(result.status === "prechecked");
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.binding));
    assert.equal("canSend" in result, false);
    assert.equal("canSend" in result.binding, false);
    assert.equal(evaluateSendGuards(result as unknown as SendGuardInput).status, "blocked");
    assert.deepEqual(input, before);
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes(input.draft.body), false);
    assert.equal(serialized.includes(input.draft.to[0]), false);
    input.vendor!.stopContact.value = true;
    blocked(input, "guards");
  });
});
