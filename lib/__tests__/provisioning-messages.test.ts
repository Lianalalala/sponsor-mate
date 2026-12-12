// 首頁「社團資料庫」區塊的訊息與顯示狀態。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { provisionNotice, spreadsheetPanel } from "../provisioning/messages.ts";
import type { ProvisioningState } from "../sheets/provisioning.ts";

const CLUB = "11111111-1111-4111-8111-111111111111";
const state = (patch: Partial<ProvisioningState>): ProvisioningState => ({
  clubId: CLUB, clubName: "測試社", spreadsheetId: null, operation: null, ...patch,
});

describe("建立資料庫的結果訊息（provisionNotice）", () => {
  it("認得的狀態和代碼才顯示", () => {
    assert.equal(provisionNotice({ sheet: "ready" })?.kind, "success");
    assert.equal(provisionNotice({ sheet: "in_progress" })?.kind, "info");
    assert.equal(provisionNotice({ sheet: "needs_review" })?.kind, "error");
    for (const code of ["forbidden", "authorization_failed", "not_configured", "bad_request", "unexpected"]) {
      assert.equal(provisionNotice({ sheet_error: code })?.kind, "error", code);
    }
  });

  it("不認得、重複或奇怪的值：不顯示，也不把網址內容印出來", () => {
    for (const params of [
      {},
      { sheet: "done" },
      { sheet: ["ready", "ready"] },
      { sheet_error: "<script>alert(1)</script>" },
      { sheet_error: "toString" },
      { sheet: "__proto__" },
    ]) {
      assert.equal(provisionNotice(params), null, JSON.stringify(params));
    }
  });
});

describe("社團資料庫區塊要顯示什麼（spreadsheetPanel）", () => {
  it("已綁定：顯示試算表連結", () => {
    assert.deepEqual(spreadsheetPanel(state({ spreadsheetId: "abc_DEF-123" })), {
      kind: "ready",
      url: "https://docs.google.com/spreadsheets/d/abc_DEF-123/edit",
    });
  });

  it("還沒有：顯示建立按鈕", () => {
    assert.deepEqual(spreadsheetPanel(state({})), { kind: "can_create" });
  });

  it("建立中、等核對：不顯示按鈕", () => {
    const op = (status: "in_progress" | "needs_review") => ({ operationId: "op-1", status, spreadsheetId: null });
    assert.deepEqual(spreadsheetPanel(state({ operation: op("in_progress") })), { kind: "in_progress" });
    assert.deepEqual(spreadsheetPanel(state({ operation: op("needs_review") })), { kind: "needs_review" });
  });

  it("試算表 ID 格式不對時不組連結", () => {
    assert.notEqual(spreadsheetPanel(state({ spreadsheetId: "a/../b" })).kind, "ready");
  });
});
