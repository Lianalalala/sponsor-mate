// M3：疑似重複頁「全部當成不同廠商」。純函式；名稱都是虛構的。
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { separateAll } from "../duplicate-actions.ts";

const existing = (name: string) => ({
  id: "V-0001", name, email: null, contactMethod: null, contactInfo: "", contactPerson: null,
  otherChannels: null, stopContact: false, phone: "", title: "", industry: "", contactNote: "", notes: "",
});

describe("全部當成不同廠商", () => {
  it("每組都選不同廠商；同名的列自動填不重複的名稱，不同名的保留原名", () => {
    const decisions = separateAll([
      { signature: "g1", existing: [], rows: [{ id: "r1", vendorName: "示範咖啡" }, { id: "r2", vendorName: "示範咖啡" }] },
      { signature: "g2", existing: [existing("範例文具")], rows: [{ id: "r3", vendorName: "範例文具" }] },
      { signature: "g3", existing: [], rows: [{ id: "r4", vendorName: "示範書店" }, { id: "r5", vendorName: "示範書局" }] },
    ]);
    assert.deepEqual(decisions.g1, { kind: "separate", names: { r1: "示範咖啡", r2: "示範咖啡（2）" } });
    assert.deepEqual(decisions.g2, { kind: "separate", names: { r3: "範例文具（2）" } });
    assert.deepEqual(decisions.g3, { kind: "separate", names: { r4: "示範書店", r5: "示範書局" } });
  });

  it("不會產生合併的決定（D-041 不自動合併）", () => {
    const decisions = separateAll([{ signature: "g1", existing: [], rows: [{ id: "r1", vendorName: "示範咖啡" }] }]);
    assert.ok(Object.values(decisions).every((d) => d.kind === "separate"));
  });
});
