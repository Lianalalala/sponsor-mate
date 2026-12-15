import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeTasks, taskBadge, type TaskInput } from "../compute.ts";

const LEAD = "lead@example.invalid";
const WANG = "wang@example.invalid";

function input(overrides: Partial<TaskInput> = {}): TaskInput {
  return {
    events: [{ id: "E-0001", name: "耶誕舞會", status: "招商中" }, { id: "E-0009", name: "去年舞會", status: "歷史" }],
    vendors: [
      { id: "V-0001", name: "示範咖啡", stopContact: false, hasEmail: true },
      { id: "V-0002", name: "範例文具", stopContact: false, hasEmail: true },
      { id: "V-0003", name: "示範書店", stopContact: true, hasEmail: true },
      { id: "V-0004", name: "示範花店", stopContact: false, hasEmail: false },
      { id: "V-0005", name: "示範麵包", stopContact: false, hasEmail: true },
    ],
    assignments: [
      { eventId: "E-0001", vendorId: "V-0001", assigneeEmail: LEAD },
      { eventId: "E-0001", vendorId: "V-0002", assigneeEmail: WANG },
      { eventId: "E-0001", vendorId: "V-0004", assigneeEmail: WANG },
      { eventId: "E-0001", vendorId: "V-0005", assigneeEmail: WANG },
    ],
    drafts: [],
    importNeedsReview: 0,
    ...overrides,
  };
}
const byKey = (cats: ReturnType<typeof computeTasks>) => Object.fromEntries(cats.map((c) => [c.key, c]));

describe("公關長的待辦（5 類）", () => {
  it("分類順序固定；0 筆的類別數量是 0（畫面收起來）", () => {
    const cats = computeTasks("pr_lead", LEAD, input());
    assert.deepEqual(cats.map((c) => c.key), ["assign", "write", "approve", "send_unknown", "import_review"]);
    assert.equal(byKey(cats).approve.count, 0);
  });

  it("分配廠商：每個進行中的活動還有幾家未分配（停止聯絡不算、歷史活動不列）", () => {
    const cats = byKey(computeTasks("pr_lead", LEAD, input({ assignments: [] })));
    assert.deepEqual(cats.assign.items.map((i) => [i.eventId, i.count]), [["E-0001", 4]]);
    assert.equal(cats.assign.count, 4);
  });

  it("待寫信邀約：分配給自己、還沒寄出的廠商", () => {
    const cats = byKey(computeTasks("pr_lead", LEAD, input()));
    assert.deepEqual(cats.write.items.map((i) => i.vendorName), ["示範咖啡"]);
  });

  it("待核准＝組員送審的信；寄送結果待確認＝unknown；匯入待核對＝needs_review 批次", () => {
    const cats = byKey(computeTasks("pr_lead", LEAD, input({
      drafts: [
        { draftId: "d2", eventId: "E-0001", vendorId: "V-0002", status: "in_review", rejectNote: null, createdBy: WANG },
        { draftId: "d5", eventId: "E-0001", vendorId: "V-0005", status: "unknown", rejectNote: null, createdBy: WANG },
      ],
      importNeedsReview: 1,
    })));
    assert.deepEqual(cats.approve.items.map((i) => [i.draftId, i.submittedBy]), [["d2", WANG]]);
    assert.deepEqual(cats.send_unknown.items.map((i) => i.draftId), ["d5"]);
    assert.equal(cats.import_review.count, 1);
  });

  it("全部寄完 → 寫信與分配的待辦都消失", () => {
    const drafts = ["V-0001", "V-0002", "V-0004", "V-0005"].map((vendorId) => ({ draftId: vendorId, eventId: "E-0001", vendorId, status: "sent" as const, rejectNote: null, createdBy: LEAD }));
    const cats = computeTasks("pr_lead", LEAD, input({ drafts }));
    assert.equal(taskBadge(cats), 0);
  });
});

describe("組員的待辦（3 類）", () => {
  it("只看分配給自己的：還沒有草稿 → 待寫信邀約", () => {
    const cats = computeTasks("member", WANG, input());
    assert.deepEqual(cats.map((c) => c.key), ["write", "drafts", "rejected"]);
    assert.deepEqual(byKey(cats).write.items.map((i) => i.vendorName), ["範例文具", "示範花店", "示範麵包"]);
  });

  it("按了「稍後再確認」的草稿（草稿待確認）→ 草稿待確認；被退回 → 送審被退回（帶原因）；已送審的在等公關長，不列", () => {
    const cats = byKey(computeTasks("member", WANG, input({
      drafts: [
        { draftId: "d2", eventId: "E-0001", vendorId: "V-0002", status: "draft", rejectNote: null, createdBy: WANG },
        { draftId: "d4", eventId: "E-0001", vendorId: "V-0004", status: "rejected", rejectNote: "補上活動日期", createdBy: WANG },
        { draftId: "d5", eventId: "E-0001", vendorId: "V-0005", status: "in_review", rejectNote: null, createdBy: WANG },
      ],
    })));
    assert.deepEqual(cats.drafts.items.map((i) => i.draftId), ["d2"]);
    assert.deepEqual(cats.rejected.items.map((i) => [i.draftId, i.rejectNote]), [["d4", "補上活動日期"]]);
    assert.equal(cats.write.count, 0);
  });

  it("寄出成功後，這家廠商從待辦消失；全部寄完 → 沒有待辦", () => {
    const sent = (vendorId: string) => ({ draftId: vendorId, eventId: "E-0001", vendorId, status: "sent" as const, rejectNote: null, createdBy: WANG });
    const one = byKey(computeTasks("member", WANG, input({ drafts: [sent("V-0002")] })));
    assert.ok(!one.write.items.some((i) => i.vendorId === "V-0002"));
    assert.equal(taskBadge(computeTasks("member", WANG, input({ drafts: ["V-0002", "V-0004", "V-0005"].map(sent) }))), 0);
  });

  it("看不到別人的分配與公關長的類別", () => {
    const cats = computeTasks("member", WANG, input({ importNeedsReview: 3 }));
    assert.ok(cats.every((c) => c.items.every((i) => i.vendorId !== "V-0001")));
    assert.ok(!cats.some((c) => c.key === "import_review" || c.key === "assign"));
  });
});
