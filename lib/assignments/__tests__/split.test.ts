import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { evenSplit } from "../split.ts";

const v = (n: number, stopContact = false) => ({ id: `V-${String(n).padStart(4, "0")}`, name: `示範廠商${n}`, stopContact });
const ids = (...ns: number[]) => ns.map((n) => v(n).id);

describe("evenSplit：平均分配廠商", () => {
  it("剛好除盡：每人分到一樣多，依順序切成連續的段", () => {
    const r = evenSplit([1, 2, 3, 4, 5, 6].map((n) => v(n)), ["wang@example.invalid", "chen@example.invalid"]);
    assert.deepEqual(r.groups, [
      { assigneeEmail: "wang@example.invalid", vendorIds: ids(1, 2, 3) },
      { assigneeEmail: "chen@example.invalid", vendorIds: ids(4, 5, 6) },
    ]);
    assert.deepEqual(r.excluded, []);
  });

  it("除不盡：多出來的由排前面的人各多拿 1 家（7 家分 3 人 → 3、2、2）", () => {
    const r = evenSplit([1, 2, 3, 4, 5, 6, 7].map((n) => v(n)), ["a@example.invalid", "b@example.invalid", "c@example.invalid"]);
    assert.deepEqual(r.groups.map((g) => g.vendorIds.length), [3, 2, 2]);
    assert.deepEqual(r.groups[0].vendorIds, ids(1, 2, 3));
    assert.deepEqual(r.groups[2].vendorIds, ids(6, 7));
  });

  it("結果固定：同樣的輸入每次分法一樣", () => {
    const input = [1, 2, 3, 4, 5].map((n) => v(n));
    assert.deepEqual(evenSplit(input, ["a@example.invalid", "b@example.invalid"]), evenSplit(input, ["a@example.invalid", "b@example.invalid"]));
  });

  it("要求停止聯絡的廠商排除，不分給任何人", () => {
    const r = evenSplit([v(1), v(2, true), v(3), v(4)], ["a@example.invalid", "b@example.invalid"]);
    assert.deepEqual(r.groups.flatMap((g) => g.vendorIds), ids(1, 3, 4));
    assert.deepEqual(r.excluded, [{ id: v(2).id, name: "示範廠商2", reason: "stop_contact" }]);
  });

  it("已經分配過的廠商不重分", () => {
    const r = evenSplit([v(1), v(2), v(3)], ["a@example.invalid"], new Set([v(2).id]));
    assert.deepEqual(r.groups, [{ assigneeEmail: "a@example.invalid", vendorIds: ids(1, 3) }]);
    assert.equal(r.excluded[0].reason, "already_assigned");
  });

  it("人比廠商多：後面的人分到 0 家", () => {
    const r = evenSplit([v(1)], ["a@example.invalid", "b@example.invalid"]);
    assert.deepEqual(r.groups.map((g) => g.vendorIds.length), [1, 0]);
  });

  it("email 大小寫與重複只算一次；沒有人時不分配", () => {
    assert.equal(evenSplit([v(1), v(2)], ["A@Example.invalid", "a@example.invalid"]).groups.length, 1);
    const none = evenSplit([v(1), v(2)], []);
    assert.deepEqual(none.groups, []);
    assert.deepEqual(none.leftover, ids(1, 2));
  });
});
