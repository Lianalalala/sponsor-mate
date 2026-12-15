import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countQuery, measureQueries } from "../db/query-meter.ts";

describe("查詢計數器（measureQueries）", () => {
  it("只計算包在裡面的查詢，並行的兩段互不影響", async () => {
    countQuery(); // 外面的不算
    const [a, b] = await Promise.all([
      measureQueries(async () => { countQuery(); await Promise.resolve(); countQuery(); return "a"; }),
      measureQueries(async () => { countQuery(); return "b"; }),
    ]);
    assert.deepEqual([a.result, a.queries], ["a", 2]);
    assert.deepEqual([b.result, b.queries], ["b", 1]);
  });
});
