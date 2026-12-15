import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createFakeDb } from "../../__tests__/helpers/fake-db.ts";
import { checkAssignment } from "../rules.ts";
import { applyAssignments, type AssignmentDeps } from "../service.ts";
import { applyAssignmentEntries, type AssignmentEntry } from "../store.ts";

const LEAD = "lead@example.invalid";
const WANG = "wang@example.invalid";

function deps(overrides: Partial<AssignmentDeps> = {}) {
  const writes: { eventId: string; entries: readonly AssignmentEntry[] }[] = [];
  const state = new Map<string, string>();
  const d: AssignmentDeps = {
    loadVendors: async () => [
      { id: "V-0001", name: "示範咖啡", stopContact: false },
      { id: "V-0002", name: "範例文具", stopContact: false },
      { id: "V-0003", name: "示範書店", stopContact: true },
    ],
    loadEvents: async () => [{ id: "E-0001", name: "耶誕舞會", status: "招商中" }, { id: "E-0002", name: "去年舞會", status: "歷史" }],
    listMemberEmails: async () => [LEAD, WANG],
    applyEntries: async (eventId, _actor, entries) => {
      writes.push({ eventId, entries });
      const previous = entries.map((e) => ({ vendorId: e.vendorId, assigneeEmail: state.get(e.vendorId) ?? null }));
      for (const e of entries) {
        if (e.assigneeEmail === null) state.delete(e.vendorId);
        else state.set(e.vendorId, e.assigneeEmail); // 同一家廠商只有一筆（主鍵），再分配就是改負責人
      }
      return previous;
    },
    ...overrides,
  };
  return { d, writes, state };
}

describe("applyAssignments：按下確認分配時，伺服器再檢查一次", () => {
  it("公關長分配給組員：寫入，並回傳變更前的狀態（給復原用）", async () => {
    const { d, writes } = deps();
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: "Wang@Example.invalid" }] });
    assert.deepEqual(r, { ok: true, previous: [{ vendorId: "V-0001", assigneeEmail: null }] });
    assert.deepEqual(writes[0].entries, [{ vendorId: "V-0001", assigneeEmail: WANG }]);
  });

  it("可以分配給自己（公關長也是成員）", async () => {
    const { d } = deps();
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0002", assigneeEmail: LEAD }] });
    assert.equal(r.ok, true);
  });

  it("唯一性：同一家廠商再分配一次是改負責人，不會變成兩筆", async () => {
    const { d, state } = deps();
    await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: WANG }] });
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: LEAD }] });
    assert.deepEqual(r, { ok: true, previous: [{ vendorId: "V-0001", assigneeEmail: WANG }] });
    assert.equal(state.size, 1);
    assert.equal(state.get("V-0001"), LEAD);
  });

  it("同一批出現兩次同一家廠商 → 不寫", async () => {
    const { d, writes } = deps();
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: WANG }, { vendorId: "V-0001", assigneeEmail: LEAD }] });
    assert.equal(r.ok, false);
    assert.equal(writes.length, 0);
  });

  it("非公關長不能分配（連資料都不讀）", async () => {
    let read = false;
    const { d, writes } = deps({ loadVendors: async () => { read = true; return []; } });
    for (const role of ["member", null] as const) {
      const r = await applyAssignments(d, { email: WANG, role }, { eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: WANG }] });
      assert.deepEqual(r.ok ? null : r.code, "not_lead");
    }
    assert.equal(read, false);
    assert.equal(writes.length, 0);
  });

  it("分配給不是社團成員的人 → 擋下", async () => {
    const { d, writes } = deps();
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: "stranger@example.invalid" }] });
    assert.equal(r.ok ? null : r.code, "not_member");
    assert.equal(writes.length, 0);
  });

  it("要求停止聯絡的廠商不能分配；整批任何一家不通過就整批不寫", async () => {
    const { d, writes } = deps();
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, {
      eventId: "E-0001", entries: [{ vendorId: "V-0001", assigneeEmail: WANG }, { vendorId: "V-0003", assigneeEmail: WANG }],
    });
    assert.equal(r.ok ? null : r.code, "stop_contact");
    assert.match(r.ok ? "" : r.message, /示範書店/);
    assert.equal(writes.length, 0);
  });

  it("廠商或活動不存在、歷史活動 → 擋下", async () => {
    const { d, writes } = deps();
    const missingVendor = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0999", assigneeEmail: WANG }] });
    const missingEvent = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0999", entries: [{ vendorId: "V-0001", assigneeEmail: WANG }] });
    const history = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0002", entries: [{ vendorId: "V-0001", assigneeEmail: WANG }] });
    assert.deepEqual([missingVendor, missingEvent, history].map((r) => (r.ok ? null : r.code)), ["vendor_missing", "event_missing", "event_missing"]);
    assert.equal(writes.length, 0);
  });

  it("取消分配：停止聯絡的廠商也可以取消", async () => {
    const { d, writes } = deps();
    const r = await applyAssignments(d, { email: LEAD, role: "pr_lead" }, { eventId: "E-0001", entries: [{ vendorId: "V-0003", assigneeEmail: null }] });
    assert.equal(r.ok, true);
    assert.deepEqual(writes[0].entries, [{ vendorId: "V-0003", assigneeEmail: null }]);
  });
});

describe("checkAssignment", () => {
  it("取消分配不需要對方是成員", () => {
    assert.deepEqual(checkAssignment({ actorRole: "pr_lead", assigneeEmail: null, memberEmails: [], vendor: { id: "V-1", name: "x", stopContact: true }, event: { id: "E-1", name: "y", status: "籌備中" } }), { ok: true });
  });
});

describe("applyAssignmentEntries：資料庫寫法", () => {
  it("同一個交易：先鎖住舊分配，再以主鍵 upsert（同一家廠商只會有一筆）", async () => {
    const { db, queries, transactions } = createFakeDb((q) => (q.sql.startsWith("select") ? [{ vendor_id: "V-0001", assignee_email: WANG }] : []));
    const previous = await applyAssignmentEntries(db, { clubId: "club-1", eventId: "E-0001", actor: LEAD, entries: [{ vendorId: "V-0001", assigneeEmail: LEAD }, { vendorId: "V-0002", assigneeEmail: null }] });
    assert.deepEqual(previous, [{ vendorId: "V-0001", assigneeEmail: WANG }, { vendorId: "V-0002", assigneeEmail: null }]);
    assert.deepEqual(transactions, ["begin", "commit"]);
    assert.match(queries[0].sql, /for update/);
    assert.ok(queries.some((q) => q.sql.startsWith('delete from "vendor_assignment"') && q.parameters.includes("V-0002")));
    const insert = queries.find((q) => q.sql.startsWith('insert into "vendor_assignment"'));
    assert.ok(insert);
    assert.match(insert.sql, /on conflict \("club_id", "event_id", "vendor_id"\) do update set/);
    assert.ok(insert.parameters.includes("club-1"));
  });
});
