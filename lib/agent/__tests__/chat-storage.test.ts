import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { toStored } from "../chat-storage.ts";

describe("對話存 sessionStorage 的內容", () => {
  it("只存文字、連結、步驟與信件卡片 ID；確認卡不存、信件內容不存", () => {
    const stored = toStored([
      { role: "user", content: "幫我寫信" },
      {
        role: "assistant", content: "寫好了", links: [{ label: "打開我的待辦", href: "/tasks" }],
        drafts: [{ id: "d1", subject: "主旨", body: "很長的內文" }], assignments: [{ eventId: "E-1" }], vendors: [{ id: "x" }], createEvent: { reason: "requested" },
        steps: [{ id: "s1", state: "done", label: "查詢廠商名單（3 家）" }, { id: "s2", state: "running", label: "擬邀約信" }],
      },
    ]);
    assert.deepEqual(stored[1], {
      role: "assistant", content: "寫好了", links: [{ label: "打開我的待辦", href: "/tasks" }],
      steps: [{ id: "s1", state: "done", label: "查詢廠商名單（3 家）" }, { id: "s2", state: "error", label: "擬邀約信" }],
      draftIds: ["d1"],
    });
    assert.ok(!JSON.stringify(stored).includes("很長的內文"));
  });
});
