import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { setupChecklist } from "../setup.ts";

describe("開始設定清單", () => {
  const none = { activeEvents: 0, vendors: 0, importSkipped: false, members: 1, sentMails: 0 };
  it("剛開始：0／4", () => assert.deepEqual(setupChecklist(none)?.items.map((i) => i.done), [false, false, false, false]));
  it("略過匯入也算完成「匯入舊資料」", () => assert.equal(setupChecklist({ ...none, importSkipped: true })?.items[1].done, true));
  it("全部完成就不顯示", () => assert.equal(setupChecklist({ activeEvents: 1, vendors: 3, importSkipped: false, members: 2, sentMails: 1 }), null));
});
