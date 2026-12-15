import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildVendorRows, filterVendorRows, pickEvent, type VendorInfo } from "../vendor-rows.ts";

const vendor = (id: string, name: string, extra: Partial<VendorInfo> = {}): VendorInfo => ({
  id, name, email: "", phone: "", contactMethod: "", contactInfo: "", contactPerson: "", note: "", stopContact: false, ...extra,
});
const events = [{ id: "E-0001", name: "耶誕舞會", status: "招商中" }, { id: "E-0002", name: "春季講座", status: "籌備中" }, { id: "E-0000", name: "去年", status: "歷史" }];
const WANG = "wang@example.invalid";

describe("buildVendorRows：廠商頁表格", () => {
  const rows = buildVendorRows({
    vendors: [vendor("V-0001", "示範咖啡", { email: "cafe@example.invalid" }), vendor("V-0002", "範例文具"), vendor("V-0003", "示範書店", { stopContact: true })],
    events,
    assignments: [{ eventId: "E-0001", vendorId: "V-0001", assigneeEmail: WANG, assignedAt: new Date("2026-12-14T00:00:00Z") }, { eventId: "E-0002", vendorId: "V-0002", assigneeEmail: WANG, assignedAt: new Date("2026-12-14T00:00:00Z") }],
    drafts: [{ eventId: "E-0001", vendorId: "V-0001", draftId: "d1", updatedAt: new Date("2026-12-15T00:00:00Z"), state: { status: "in_review", rejectNote: null } }],
    eventId: "E-0001",
  });
  it("依選取的活動顯示負責人與狀態；同一家在不同活動可以不同", () => {
    assert.deepEqual(rows.map((r) => [r.id, r.assignee, r.status]), [["V-0001", WANG, "in_review"], ["V-0002", null, "unassigned"], ["V-0003", null, "unassigned"]]);
    assert.deepEqual(rows[1].events.map((e) => [e.eventId, e.status]), [["E-0001", "unassigned"], ["E-0002", "assigned"]]);
  });
  it("詳情面板只列不是歷史的活動；最後更新取分配與草稿較晚的時間", () => {
    assert.equal(rows[0].events.length, 2);
    assert.equal(rows[0].updatedAt, "2026-12-15T00:00:00.000Z");
    assert.equal(rows[1].updatedAt, null);
  });
  it("篩選：未分配、分配給我、狀態、搜尋", () => {
    assert.deepEqual(filterVendorRows(rows, "unassigned", WANG, "").map((r) => r.id), ["V-0002", "V-0003"]);
    assert.deepEqual(filterVendorRows(rows, "mine", "Wang@example.invalid", "").map((r) => r.id), ["V-0001"]);
    assert.deepEqual(filterVendorRows(rows, "in_review", WANG, "").map((r) => r.id), ["V-0001"]);
    assert.deepEqual(filterVendorRows(rows, "all", WANG, "cafe@").map((r) => r.id), ["V-0001"]);
  });
});

describe("pickEvent", () => {
  it("網址指定的活動存在就用；否則第一個不是歷史的；歷史活動不能選", () => {
    assert.equal(pickEvent(events, "E-0002"), "E-0002");
    assert.equal(pickEvent(events, "E-0000"), "E-0001");
    assert.equal(pickEvent(events, null), "E-0001");
    assert.equal(pickEvent([], null), null);
  });
});
