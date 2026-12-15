// 活動頁招商進度（M12）：未分配／已分配／已寄出的家數。純函式，不連資料庫。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { aggregateEventProgress, hasAnyProgress } from "../event-progress/aggregate.ts";
import { loadSentLinks } from "../event-progress/db.ts";
import { createFakeDb } from "./helpers/fake-db.ts";

describe("aggregateEventProgress", () => {
  it("同一家廠商只算一次，狀態取已寄出 > 已分配 > 未分配", () => {
    const rows = aggregateEventProgress({
      eventIds: ["E1", "E2"],
      candidates: [
        { eventId: "E1", vendorId: "V1" },
        { eventId: "E1", vendorId: "V2" },
        { eventId: "E1", vendorId: "V3" },
        { eventId: "E1", vendorId: "V4" },
      ],
      assignments: [
        { eventId: "E1", vendorId: "V2" },
        { eventId: "E1", vendorId: "V3" },
      ],
      sent: [
        { eventId: "E1", vendorId: "V3" },
        { eventId: "E1", vendorId: "V3" },
        { eventId: "E2", vendorId: "V9" },
      ],
    });
    assert.deepEqual(rows, [
      { eventId: "E1", unassigned: 2, assigned: 1, sent: 1, total: 4 },
      { eventId: "E2", unassigned: 0, assigned: 0, sent: 1, total: 1 },
    ]);
  });

  it("不在活動清單上的資料、空白廠商 ID 不算", () => {
    const rows = aggregateEventProgress({ eventIds: ["E1"], sent: [{ eventId: "X", vendorId: "V1" }, { eventId: "E1", vendorId: "  " }] });
    assert.deepEqual(rows, [{ eventId: "E1", unassigned: 0, assigned: 0, sent: 0, total: 0 }]);
  });

  it("只有寄出資料（分配資料還沒接上）也能算", () => {
    const rows = aggregateEventProgress({ eventIds: ["E1"], sent: [{ eventId: "E1", vendorId: "V1" }] });
    assert.equal(rows[0].sent, 1);
    assert.equal(rows[0].total, 1);
  });

  it("全部是 0 就不顯示", () => {
    assert.equal(hasAnyProgress(aggregateEventProgress({ eventIds: ["E1", "E2"] })), false);
    assert.equal(hasAnyProgress(aggregateEventProgress({ eventIds: [] })), false);
    assert.equal(hasAnyProgress([{ eventId: "E1", unassigned: 1, assigned: 0, sent: 0, total: 1 }]), true);
  });
});

describe("loadSentLinks", () => {
  it("只讀這個社團、狀態是已寄出的信", async () => {
    const { db, queries } = createFakeDb(() => [{ activity_id: "E1", vendor_id: "V1" }]);
    const links = await loadSentLinks(db, "club-1");
    assert.deepEqual(links, [{ eventId: "E1", vendorId: "V1" }]);
    assert.match(queries[0].sql, /where "a"\."club_id" = \$1 and "a"\."status" = \$2/);
    assert.deepEqual(queries[0].parameters, ["club-1", "sent"]);
  });
});
