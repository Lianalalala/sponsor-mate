import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createEventCardFor, resumeMessage } from "./create-event-card.ts";

describe("createEventCardFor：沒有活動才出建立活動卡片", () => {
  it("列活動回傳 0 筆 → 出卡片", () => {
    assert.deepEqual(createEventCardFor("no_events", []), { reason: "no_events" });
  });
  it("有活動 → 不出卡片（不能說沒有活動）", () => {
    assert.equal(createEventCardFor("no_events", [{ id: "E-0001" }]), null);
  });
  it("使用者直接說要建立活動 → 不管有沒有活動都出", () => {
    assert.deepEqual(createEventCardFor("requested", []), { reason: "requested" });
    assert.deepEqual(createEventCardFor("requested", [{ id: "E-0001" }]), { reason: "requested" });
  });
});

describe("resumeMessage：建立後接著做原本的事", () => {
  it("帶上活動名稱、ID 和原本的要求", () => {
    const text = resumeMessage({ id: "E-0003", name: "耶誕舞會" }, "幫我寫邀約信給全家");
    assert.match(text, /耶誕舞會/);
    assert.match(text, /E-0003/);
    assert.match(text, /幫我寫邀約信給全家/);
  });
  it("沒有原本的要求（從首頁入口開卡片）→ 請 Agent 建議下一步", () => {
    assert.match(resumeMessage({ id: "E-0003", name: "耶誕舞會" }, "  "), /建議下一步/);
  });
});

describe("首頁 Agent 沒有建立活動、核准、寄出的路徑（D-038）", () => {
  const source = readFileSync(new URL("./chat.ts", import.meta.url), "utf8");
  const code = source.replace(/\/\/.*$/gmu, "").replace(/\/\*[\s\S]*?\*\//gu, "");
  const toolNames = [...code.matchAll(/^ {4}(\w+): tool\(/gmu)].map((m) => m[1]);

  it("讀得到工具清單（避免這個測試變成空測試）", () => {
    assert.ok(toolNames.includes("list_events"));
    assert.ok(toolNames.includes("show_create_event_card"));
  });
  it("沒有 create／add／approve／send 開頭的工具", () => {
    for (const name of toolNames) assert.doesNotMatch(name, /^(create|add|approve|send|update)_/u, name);
  });
  it("不 import 也不呼叫建立／修改活動、核准、寄信的功能", () => {
    for (const forbidden of [/\bcreateEvent\s*\(/u, /\bupdateEvent\s*\(/u, /\bupdateEventStatus\b/u, /\bapproveDraft\b/u, /mail-send\//u, /\/api\/(events|mail-send|mail-drafts\/approve)/u]) {
      assert.doesNotMatch(code, forbidden);
    }
  });
});
