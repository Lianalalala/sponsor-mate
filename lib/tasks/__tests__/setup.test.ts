import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { setupChecklist } from "../setup.ts";

describe("開始設定清單", () => {
  const none = { activeEvents: 0, vendors: 0, importSkipped: false, members: 1, sentMails: 0 };
  it("剛開始：0／4", () => assert.deepEqual(setupChecklist(none)?.items.map((i) => i.done), [false, false, false, false]));
  it("略過匯入也算完成「匯入舊資料」", () => assert.equal(setupChecklist({ ...none, importSkipped: true })?.items[1].done, true));
  it("寄出第一封邀約信：只要有一封寄出成功就打勾", () => {
    assert.equal(setupChecklist({ ...none, sentMails: 0 })?.items[3].done, false);
    assert.equal(setupChecklist({ ...none, sentMails: 1 })?.items[3].done, true);
  });
  it("前三步完成後寄出第一封信：清單跑完、不再顯示", () => {
    const three = { activeEvents: 1, vendors: 3, importSkipped: false, members: 2, sentMails: 0 };
    assert.equal(setupChecklist(three)?.items.filter((i) => i.done).length, 3);
    assert.equal(setupChecklist({ ...three, sentMails: 1 }), null);
  });
  it("全部完成就不顯示", () => assert.equal(setupChecklist({ activeEvents: 1, vendors: 3, importSkipped: false, members: 2, sentMails: 1 }), null));
});
