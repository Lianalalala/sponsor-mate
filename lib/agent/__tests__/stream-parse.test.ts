import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { mergeStep, splitLines } from "../stream-parse.ts";

describe("Agent 串流解析", () => {
  it("一行一個事件，不完整的一行留到下次", () => {
    const first = splitLines("", '{"type":"text","text":"你"}\n{"type":"te');
    assert.deepEqual(first.events, [{ type: "text", text: "你" }]);
    const second = splitLines(first.rest, 'xt","text":"好"}\n');
    assert.deepEqual(second.events, [{ type: "text", text: "好" }]);
    assert.equal(second.rest, "");
  });
  it("壞掉的行略過", () => assert.deepEqual(splitLines("", "oops\n{\"a\":1}\n").events, [{ a: 1 }]));
  it("同一個工具的步驟：執行中 → 完成，順序不變", () => {
    let steps = mergeStep([], { id: "a", state: "running", label: "查詢廠商名單" });
    steps = mergeStep(steps, { id: "b", state: "running", label: "擬邀約信" });
    steps = mergeStep(steps, { id: "a", state: "done", label: "查詢廠商名單（32 家）" });
    assert.deepEqual(steps.map((s) => [s.id, s.state, s.label]), [["a", "done", "查詢廠商名單（32 家）"], ["b", "running", "擬邀約信"]]);
  });
});
