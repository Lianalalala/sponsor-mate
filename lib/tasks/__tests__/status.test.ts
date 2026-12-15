import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { STATUS_KEYS } from "./status-keys.ts";
import { draftState, vendorEventStatus, type DraftFacts } from "../status.ts";

const at = (m: number) => new Date(Date.UTC(2026, 11, 15, 8, m));
const base: DraftFacts = { currentRevision: 1, approvedRevision: null, sendStatus: null, reviews: [] };

describe("draftState", () => {
  it("新草稿 → 草稿待確認", () => assert.deepEqual(draftState(base), { status: "draft", rejectNote: null }));
  it("送審目前版本 → 已送審", () => assert.equal(draftState({ ...base, reviews: [{ action: "submit", revision: 1, note: null, at: at(1) }] }).status, "in_review"));
  it("送審後又改過 → 回到草稿待確認（要重新送審）", () =>
    assert.equal(draftState({ ...base, currentRevision: 2, reviews: [{ action: "submit", revision: 1, note: null, at: at(1) }] }).status, "draft"));
  it("退回 → 已退回並帶原因；改過內容也維持，直到重新送審", () => {
    const reviews = [{ action: "submit" as const, revision: 1, note: null, at: at(1) }, { action: "reject" as const, revision: 1, note: "語氣太口語", at: at(2) }];
    assert.deepEqual(draftState({ ...base, reviews }), { status: "rejected", rejectNote: "語氣太口語" });
    assert.equal(draftState({ ...base, currentRevision: 2, reviews }).status, "rejected");
    assert.equal(draftState({ ...base, currentRevision: 2, reviews: [...reviews, { action: "submit", revision: 2, note: null, at: at(3) }] }).status, "in_review");
  });
  it("核准目前版本 → 已核准；寄送失敗 → 寄送失敗", () => {
    assert.equal(draftState({ ...base, approvedRevision: 1 }).status, "approved");
    assert.equal(draftState({ ...base, approvedRevision: 1, sendStatus: "failed" }).status, "failed");
  });
  it("核准的是舊版本 → 不算核准", () => assert.equal(draftState({ ...base, currentRevision: 2, approvedRevision: 1 }).status, "draft"));
  it("寄送狀態優先", () => {
    for (const s of ["sent", "sending", "unknown"] as const) assert.equal(draftState({ ...base, sendStatus: s, approvedRevision: 1 }).status, s);
  });
  it("事件順序不影響結果（依時間判斷）", () => {
    const reviews = [{ action: "reject" as const, revision: 1, note: "x", at: at(2) }, { action: "submit" as const, revision: 1, note: null, at: at(1) }];
    assert.equal(draftState({ ...base, reviews }).status, "rejected");
  });
});

describe("vendorEventStatus", () => {
  it("沒草稿：未分配／已分配；有草稿：照草稿", () => {
    assert.equal(vendorEventStatus(null, null), "unassigned");
    assert.equal(vendorEventStatus("wang@example.invalid", null), "assigned");
    assert.equal(vendorEventStatus("wang@example.invalid", "in_review"), "in_review");
  });
  it("所有狀態都是 StatusChip 的 key（同一個狀態同一個顏色）", () => {
    for (const s of ["unassigned", "assigned", "draft", "in_review", "rejected", "approved", "sending", "sent", "unknown", "failed"]) assert.ok(STATUS_KEYS.includes(s), s);
  });
});
