import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeTasks } from "../compute.ts";
import { summaryChips } from "../summary.ts";

describe("今日摘要（數字來自待辦純函式）", () => {
  it("公關長：3 家待寫信・2 封待核准・1 封寄送結果待確認；0 的不顯示", () => {
    const LEAD = "lead@example.invalid";
    const vendors = ["V-1", "V-2", "V-3", "V-4", "V-5", "V-6"].map((id) => ({ id, name: id, stopContact: false, hasEmail: true }));
    const cats = computeTasks("pr_lead", LEAD, {
      events: [{ id: "E-1", name: "耶誕舞會", status: "招商中" }],
      vendors,
      assignments: vendors.map((v, i) => ({ eventId: "E-1", vendorId: v.id, assigneeEmail: i < 3 ? LEAD : "wang@example.invalid" })),
      drafts: [
        { draftId: "d4", eventId: "E-1", vendorId: "V-4", status: "in_review", rejectNote: null, createdBy: "w" },
        { draftId: "d5", eventId: "E-1", vendorId: "V-5", status: "in_review", rejectNote: null, createdBy: "w" },
        { draftId: "d6", eventId: "E-1", vendorId: "V-6", status: "unknown", rejectNote: null, createdBy: "w" },
      ],
      importNeedsReview: 0,
    });
    assert.deepEqual(summaryChips(cats).map((c) => c.label), ["3 家待寫信", "2 封待核准", "1 封寄送結果待確認"]);
    assert.ok(summaryChips(cats).every((c) => c.prompt.length > 0));
  });
  it("沒有待辦 → 沒有小卡", () => assert.deepEqual(summaryChips([]), []));
});
