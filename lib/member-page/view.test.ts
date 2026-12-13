import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { memberPageData } from "./mock-data.ts";
import type { Todo } from "./types.ts";
import { groupByActivity, sortTodos, todoDateLabel } from "./view.ts";

describe("todoDateLabel", () => {
  const today = "2026-12-04";

  it("今天顯示「今天」並標紅", () => {
    assert.deepEqual(todoDateLabel("2026-12-04", today), { main: "今天", sub: "12/4", urgent: true });
  });

  it("過去的日期顯示「已過期」並標紅", () => {
    assert.deepEqual(todoDateLabel("2026-12-01", today), { main: "已過期", sub: "12/1", urgent: true });
  });

  it("之後的日期顯示月/日和星期", () => {
    assert.deepEqual(todoDateLabel("2026-12-05", today), { main: "12/5", sub: "週六", urgent: false });
    assert.deepEqual(todoDateLabel("2026-12-15", today), { main: "12/15", sub: "週二", urgent: false });
  });

  it("跨年也算得對", () => {
    assert.deepEqual(todoDateLabel("2027-01-01", "2026-12-31"), { main: "1/1", sub: "週五", urgent: false });
  });
});

describe("sortTodos", () => {
  const base = { source: "system", action: "followup", vendorId: "v", activityId: "a", detail: "" } as const;
  const todos: Todo[] = [
    { ...base, id: "late", date: "2026-12-15", title: "late" },
    { ...base, id: "first-today", date: "2026-12-04", title: "first" },
    { ...base, id: "second-today", date: "2026-12-04", title: "second" },
  ];

  it("早的日期在前，同一天保持原順序", () => {
    assert.deepEqual(sortTodos(todos).map((t) => t.id), ["first-today", "second-today", "late"]);
  });

  it("不改到原本的陣列", () => {
    sortTodos(todos);
    assert.equal(todos[0].id, "late");
  });
});

describe("groupByActivity", () => {
  const { activities, vendors, assignments } = memberPageData;

  it("依活動分區，並算出已聯絡家數", () => {
    const groups = groupByActivity(activities, vendors, assignments);
    assert.deepEqual(
      groups.map((g) => [g.activity.name, g.rows.length, g.contactedCount]),
      [["2026 迎新", 3, 2], ["耶誕舞會", 2, 1]],
    );
  });

  it("沒有負責廠商的活動不顯示；找不到的廠商略過", () => {
    const groups = groupByActivity(
      [...activities, { id: "act-empty", name: "沒有廠商的活動" }],
      vendors,
      [...assignments, { vendorId: "missing", activityId: "act-xmas-ball", status: "未聯絡", contactCount: 0, daysSinceLastSent: null, nextStep: null }],
    );
    assert.deepEqual(groups.map((g) => g.activity.name), ["2026 迎新", "耶誕舞會"]);
    assert.equal(groups[1].rows.length, 2);
  });

  it("假資料的待辦都指向存在的廠商和活動", () => {
    const vendorIds = new Set(vendors.map((v) => v.id));
    const activityIds = new Set(activities.map((a) => a.id));
    for (const todo of memberPageData.todos) {
      assert.ok(vendorIds.has(todo.vendorId), todo.id);
      assert.ok(activityIds.has(todo.activityId), todo.id);
    }
  });
});
