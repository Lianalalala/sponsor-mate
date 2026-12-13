// AI 寫的信：拿掉中文旁的半形空格（避免收信軟體在空格處折行）
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { tightenCjkSpacing } from "./ai.ts";

describe("中文與數字／英文之間的空格", () => {
  it("中文旁的空格拿掉，英文單字之間保留", () => {
    assert.equal(
      tightenCjkSpacing("本次活動於 2025 年 1 月 4 日 18:30 至 21:30，設有 10 分鐘。Check2Check 公司 Hello World 很棒"),
      "本次活動於2025年1月4日18:30至21:30，設有10分鐘。Check2Check公司Hello World很棒",
    );
  });
  it("換行不動", () => {
    assert.equal(tightenCjkSpacing("第一段 A\n\n第二段"), "第一段A\n\n第二段");
  });
});
