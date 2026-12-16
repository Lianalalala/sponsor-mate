import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { LEAD_TOOLS, MEMBER_TOOLS, memberCanWorkOn, selectTools, toolNamesFor } from "../tool-policy.ts";

describe("首頁 Agent 的工具清單（依角色）", () => {
  it("組員的工具清單裡沒有分配、建立活動、新增／修改廠商", () => {
    for (const name of ["propose_assignment", "suggest_assignment", "show_create_event_card", "propose_vendor", "propose_vendor_update"]) {
      assert.ok(!(toolNamesFor("member") as readonly string[]).includes(name), name);
    }
  });
  it("成員名單（含 Email）只給公關長", () => {
    assert.ok((toolNamesFor("pr_lead") as readonly string[]).includes("list_members"));
    assert.ok(!(toolNamesFor("member") as readonly string[]).includes("list_members"));
  });
  it("system prompt 要求回答不列出 V-0001、E-0001 這類內部編號，分配時用 list_members", () => {
    const source = readFileSync(new URL("../chat.ts", import.meta.url), "utf8");
    assert.match(source, /回答裡絕對不要出現系統內部編號/);
    assert.match(source, /不要請使用者提供 Email/);
  });
  it("公關長有分配工具", () => {
    assert.ok((toolNamesFor("pr_lead") as readonly string[]).includes("propose_assignment"));
    assert.ok((toolNamesFor("pr_lead") as readonly string[]).includes("suggest_assignment"));
  });
  it("兩種角色都沒有寄出、核准、送審、退回的工具（D-038）", () => {
    for (const name of [...LEAD_TOOLS, ...MEMBER_TOOLS]) assert.doesNotMatch(name, /send(?!_quota)|approve|submit|reject|assign_now|write_assignment/);
  });
  it("selectTools 只留下清單裡的工具，清單外的（包括不認識的）一律拿掉", () => {
    const all = Object.fromEntries([...LEAD_TOOLS, "send_mail"].map((n) => [n, {}]));
    assert.deepEqual(Object.keys(selectTools(all, "member")).sort(), [...MEMBER_TOOLS].sort());
    assert.ok(!("send_mail" in selectTools(all, "pr_lead")));
  });
  it("chat.ts 真的有用 selectTools 過濾工具（不是只靠 prompt）", () => {
    const source = readFileSync(new URL("../chat.ts", import.meta.url), "utf8");
    assert.match(source, /tools: selectTools\(tools, actor\.role\)/);
  });
});

describe("memberCanWorkOn", () => {
  const a = [{ eventId: "E-0001", vendorId: "V-0001", assigneeEmail: "wang@example.invalid" }];
  it("只有分配給自己的廠商×活動", () => {
    assert.equal(memberCanWorkOn(a, "Wang@example.invalid", "E-0001", "V-0001"), true);
    assert.equal(memberCanWorkOn(a, "wang@example.invalid", "E-0002", "V-0001"), false);
    assert.equal(memberCanWorkOn(a, "lin@example.invalid", "E-0001", "V-0001"), false);
  });
});
