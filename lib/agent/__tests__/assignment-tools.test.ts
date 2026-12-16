import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { assignmentTools, resolveMember, type AgentMember, type AssignmentCard, type AssignmentToolDeps } from "../assignment-tools.ts";

const LEAD = "lead@example.invalid";
const members: AgentMember[] = [
  { email: LEAD, name: "陳小華", role: "pr_lead" },
  { email: "wang@example.invalid", name: "王小明", role: "member" },
  { email: "lin@example.invalid", name: "林小美", role: "member" },
];

function setup(assigned: { vendorId: string; assigneeEmail: string }[] = []) {
  const writes: string[] = [];
  const deps: AssignmentToolDeps & Record<string, unknown> = {
    actorEmail: LEAD,
    loadEvents: async () => [{ id: "E-0001", name: "耶誕舞會", status: "招商中" }],
    loadVendors: async () => [
      { id: "V-0001", name: "示範咖啡", stopContact: false },
      { id: "V-0002", name: "範例文具", stopContact: false },
      { id: "V-0003", name: "示範書店", stopContact: true },
      { id: "V-0004", name: "示範花店", stopContact: false },
      { id: "V-0005", name: "示範麵包", stopContact: false },
    ],
    listMembers: async () => members,
    listAssignments: async () => assigned,
    // 就算有人把寫入方法塞進 deps，工具也不能呼叫
    applyEntries: async () => { writes.push("applyEntries"); return []; },
  };
  const cards: AssignmentCard[] = [];
  const tools = assignmentTools(deps, cards);
  const call = (name: keyof typeof tools, input: unknown) =>
    (tools[name].execute as unknown as (i: unknown, o: unknown) => Promise<Record<string, unknown>>)(input, { toolCallId: "t1", messages: [] });
  return { call, cards, writes };
}

describe("分配工具只產生確認卡、不寫入（D-038）", () => {
  it("propose_assignment：把示範咖啡、範例文具分給王小明 → 一張確認卡，沒有寫入", async () => {
    const { call, cards, writes } = setup();
    const r = await call("propose_assignment", { eventId: "E-0001", vendorIds: ["V-0001", "V-0002"], assignee: "王小明" });
    assert.match(String(r.status), /確認卡/);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].kind, "single");
    assert.equal(cards[0].groups[0].assigneeEmail, "wang@example.invalid");
    assert.deepEqual(cards[0].groups[0].vendors.map((v) => v.name), ["示範咖啡", "範例文具"]);
    assert.deepEqual(writes, []);
  });

  it("propose_assignment：停止聯絡的廠商列在不能分配，不放進卡片", async () => {
    const { call, cards } = setup();
    await call("propose_assignment", { eventId: "E-0001", vendorIds: ["V-0001", "V-0003"], assignee: "我自己" });
    assert.equal(cards[0].groups[0].assigneeEmail, LEAD);
    assert.deepEqual(cards[0].groups[0].vendors.map((v) => v.id), ["V-0001"]);
    assert.equal(cards[0].skipped[0].id, "V-0003");
  });

  it("propose_assignment：找不到成員或活動 → 不出卡片", async () => {
    const { call, cards } = setup();
    assert.match(String((await call("propose_assignment", { eventId: "E-0001", vendorIds: ["V-0001"], assignee: "不存在的人" })).status), /不能分配/);
    assert.match(String((await call("propose_assignment", { eventId: "E-0999", vendorIds: ["V-0001"], assignee: "王小明" })).status), /不能分配/);
    assert.equal(cards.length, 0);
  });

  it("suggest_assignment：還沒分配的廠商平均分給組員（程式算），排除停止聯絡與已分配，沒有寫入", async () => {
    const { call, cards, writes } = setup([{ vendorId: "V-0005", assigneeEmail: LEAD }]);
    const r = await call("suggest_assignment", { eventId: "E-0001" });
    assert.match(String(r.status), /確認卡/);
    assert.equal(cards[0].kind, "plan");
    // 可分配：V-0001、V-0002、V-0004（V-0003 停止聯絡、V-0005 已分配）→ 王小明 2 家、林小美 1 家
    assert.deepEqual(cards[0].groups.map((g) => [g.assigneeEmail, g.vendors.map((v) => v.id)]), [
      ["wang@example.invalid", ["V-0001", "V-0002"]],
      ["lin@example.invalid", ["V-0004"]],
    ]);
    assert.deepEqual(cards[0].skipped.map((s) => s.id), ["V-0003"]);
    assert.deepEqual(writes, []);
  });

  it("suggest_assignment：全部都分配過了 → 不出卡片", async () => {
    const { call, cards } = setup(["V-0001", "V-0002", "V-0004", "V-0005"].map((vendorId) => ({ vendorId, assigneeEmail: LEAD })));
    const r = await call("suggest_assignment", { eventId: "E-0001" });
    assert.match(String(r.status), /沒有需要分配/);
    assert.equal(cards.length, 0);
  });
});

describe("list_members：只讀的成員名單", () => {
  it("列出名字、Email、角色，標出使用者本人；沒有寫入", async () => {
    const { call, cards, writes } = setup();
    const r = await call("list_members", {});
    assert.equal(r.total, 3);
    assert.deepEqual(r.members, [
      { name: "陳小華", email: LEAD, role: "公關長", isMe: true },
      { name: "王小明", email: "wang@example.invalid", role: "組員", isMe: false },
      { name: "林小美", email: "lin@example.invalid", role: "組員", isMe: false },
    ]);
    assert.equal(cards.length, 0);
    assert.deepEqual(writes, []);
  });

  it("「我」對應目前使用者（email 大小寫不同也算）", async () => {
    const tools = assignmentTools({
      actorEmail: "WANG@Example.invalid",
      loadEvents: async () => [], loadVendors: async () => [], listAssignments: async () => [],
      listMembers: async () => members,
    }, []);
    const r = await (tools.list_members.execute as unknown as (i: unknown, o: unknown) => Promise<{ members: { name: string; isMe: boolean }[] }>)({}, { toolCallId: "t1", messages: [] });
    assert.deepEqual(r.members.filter((m) => m.isMe).map((m) => m.name), ["王小明"]);
  });

  it("「把廠商除以三，分給我跟兩個組員」：用名單裡的人 → 平均分配確認卡（三人），沒有寫入", async () => {
    const { call, cards, writes } = setup();
    const r = await call("suggest_assignment", { eventId: "E-0001", assignees: ["我自己", "wang@example.invalid", "lin@example.invalid"] });
    assert.match(String(r.status), /確認卡/);
    // 可分配：V-0001、V-0002、V-0004、V-0005（V-0003 停止聯絡）→ 2／1／1
    assert.deepEqual(cards[0].groups.map((g) => [g.assigneeEmail, g.vendors.length]), [
      [LEAD, 2], ["wang@example.invalid", 1], ["lin@example.invalid", 1],
    ]);
    assert.deepEqual(writes, []);
  });
});

describe("resolveMember", () => {
  it("email、名字、「我自己」都找得到；模糊時回傳 null", () => {
    assert.equal(resolveMember(members, "WANG@example.invalid", LEAD)?.name, "王小明");
    assert.equal(resolveMember(members, "林小美", LEAD)?.email, "lin@example.invalid");
    assert.equal(resolveMember(members, "我自己", LEAD)?.email, LEAD);
    assert.equal(resolveMember(members, "小", LEAD), null);
  });
});
