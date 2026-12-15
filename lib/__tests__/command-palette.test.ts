// ⌘K 指令面板、鍵盤快捷鍵（M12）的純邏輯。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askAgentHref, filterPaletteItems, nextShortcut, pageItems, SHORTCUT_TIMEOUT_MS } from "../command/palette.ts";

describe("指令面板", () => {
  it("公關長看得到全部頁面；組員只看到自己的", () => {
    assert.ok(pageItems("pr_lead").some((i) => i.href === "/import"));
    assert.equal(pageItems("member").some((i) => i.href === "/import" || i.href === "/members"), false);
    assert.ok(pageItems("member").some((i) => i.href === "/tasks") && pageItems("member").some((i) => i.href === "/dashboard"));
  });

  it("篩選：不分大小寫、比對名稱與關鍵字、每個字都要符合", () => {
    const items = [...pageItems("pr_lead"), { id: "v1", label: "示範咖啡", href: "/workspace/vendors?q=1", group: "廠商" }];
    assert.deepEqual(filterPaletteItems(items, "咖啡").map((i) => i.label), ["示範咖啡"]);
    assert.deepEqual(filterPaletteItems(items, "IMPORT").map((i) => i.label), ["匯入舊資料"]);
    assert.equal(filterPaletteItems(items, "   ").length, items.length);
    assert.deepEqual(filterPaletteItems(items, "示範 咖啡").map((i) => i.label), ["示範咖啡"]);
    assert.deepEqual(filterPaletteItems(items, "示範 文具"), []);
  });

  it("問 Agent：帶到首頁並編碼文字；空白不產生", () => {
    assert.equal(askAgentHref("  幫我寫信 & 寄給示範咖啡 "), `/dashboard?ask=${encodeURIComponent("幫我寫信 & 寄給示範咖啡")}`);
    assert.equal(askAgentHref("   "), null);
    assert.ok(askAgentHref("字".repeat(800))!.length < 800 * 9 + 20);
  });
});

describe("鍵盤快捷鍵", () => {
  const base = { now: 1000, typing: false, modified: false, role: "pr_lead" as const };

  it("G 然後 H／T／V 跳頁", () => {
    const g = nextShortcut({ pendingSince: null }, { ...base, key: "g" });
    assert.equal(g.action, null);
    assert.deepEqual(nextShortcut(g.state, { ...base, key: "h", now: 1500 }).action, { kind: "go", href: "/dashboard" });
    assert.deepEqual(nextShortcut(g.state, { ...base, key: "T", now: 1500 }).action, { kind: "go", href: "/tasks" });
    assert.deepEqual(nextShortcut(g.state, { ...base, key: "v", now: 1500 }).action, { kind: "go", href: "/workspace/vendors" });
  });

  it("組員的 G H、G T 都去我的工作", () => {
    const g = nextShortcut({ pendingSince: null }, { ...base, role: "member", key: "g" });
    assert.deepEqual(nextShortcut(g.state, { ...base, role: "member", key: "h" }).action, { kind: "go", href: "/dashboard" });
  });

  it("隔太久、或只按 H 不會跳", () => {
    const g = nextShortcut({ pendingSince: null }, { ...base, key: "g" });
    assert.equal(nextShortcut(g.state, { ...base, key: "h", now: 1000 + SHORTCUT_TIMEOUT_MS + 1 }).action, null);
    assert.equal(nextShortcut({ pendingSince: null }, { ...base, key: "h" }).action, null);
  });

  it("? 顯示快捷鍵列表", () => {
    assert.deepEqual(nextShortcut({ pendingSince: null }, { ...base, key: "?" }).action, { kind: "help" });
  });

  it("在輸入框打字、或按著 ⌘／Ctrl 時不攔截", () => {
    const g = nextShortcut({ pendingSince: null }, { ...base, key: "g" });
    assert.equal(nextShortcut(g.state, { ...base, key: "h", typing: true }).action, null);
    assert.equal(nextShortcut({ pendingSince: null }, { ...base, key: "?", modified: true }).action, null);
  });
});
