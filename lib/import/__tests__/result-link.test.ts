// M5：寫入完成會導到 /dashboard?from=import&created=N。
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { importDoneHref } from "../result-link.ts";

describe("匯入完成回首頁", () => {
  it("帶上 from=import 和新增的家數", () => {
    assert.equal(importDoneHref(32), "/dashboard?from=import&created=32");
    assert.equal(importDoneHref(0), "/dashboard?from=import&created=0");
  });

  it("不合理的數字一律當 0", () => {
    assert.equal(importDoneHref(-3), "/dashboard?from=import&created=0");
    assert.equal(importDoneHref(1.5), "/dashboard?from=import&created=0");
    assert.equal(importDoneHref(Number.NaN), "/dashboard?from=import&created=0");
  });
});
