// 「建立資料庫」POST /api/club/spreadsheet 的流程（handleProvision）。
// 登入資訊、資料庫、社團 token、Google 全部用假的；token 和試算表 ID 都是測試假值。

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { handleProvision, type ProvisionHttpDeps, type ProvisionUser } from "../provisioning/flow.ts";
import { SpreadsheetCreationError } from "../sheets/create-spreadsheet.ts";
import type { ProvisioningState, ProvisioningStore } from "../sheets/provisioning.ts";

const BASE = "http://localhost:3000";
const CLUB = "11111111-1111-4111-8111-111111111111";
const FAKE_TOKEN = "ya29.fake-access-DO-NOT-LEAK";
const NEW_SHEET = "fakeSheetId_DO_NOT_LEAK";
const LEAD: ProvisionUser = { id: "user-lead", clubId: CLUB, role: "pr_lead" };

interface Options {
  user?: ProvisionUser | null | Error;
  boundSheet?: string | null;
  google?: () => Promise<string>;
}

function setup(options: Options = {}) {
  const calls = { storesFor: [] as string[], tokens: 0, google: 0, completed: [] as string[], reviews: [] as string[] };
  let state: ProvisioningState = {
    clubId: CLUB, clubName: "測試社", spreadsheetId: options.boundSheet ?? null, operation: null,
  };
  const store: ProvisioningStore = {
    readState: async () => state,
    reserve: async () => {
      state = { ...state, operation: { operationId: "op-1", status: "in_progress", spreadsheetId: null } };
      return { status: "reserved", clubId: CLUB, clubName: state.clubName, operationId: "op-1" };
    },
    recordKnownId: async () => {},
    complete: async (_club, _op, sheet) => {
      calls.completed.push(sheet);
      state = { ...state, spreadsheetId: sheet, operation: { operationId: "op-1", status: "completed", spreadsheetId: sheet } };
    },
    markNeedsReview: async (_club, _op, reason) => {
      calls.reviews.push(reason);
    },
  };
  const deps: ProvisionHttpDeps = {
    baseUrl: BASE,
    getCurrentUser: async () => {
      const user = options.user === undefined ? LEAD : options.user;
      if (user instanceof Error) throw user;
      return user;
    },
    createStore: (userId) => {
      calls.storesFor.push(userId);
      return store;
    },
    getAccessToken: async () => {
      calls.tokens++;
      return FAKE_TOKEN;
    },
    createClubSpreadsheet: async () => {
      calls.google++;
      return options.google ? options.google() : NEW_SHEET;
    },
  };
  return { deps, calls };
}

const post = (headers: Record<string, string> = { origin: BASE }) =>
  new Request(`${BASE}/api/club/spreadsheet`, { method: "POST", headers });

function location(response: Response) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const url = new URL(response.headers.get("location") ?? "");
  assert.equal(url.origin, BASE);
  // F3：直接導回「建立資料庫」那一頁，不經過「/」（不閃 Landing）
  assert.equal(url.pathname, "/onboarding/database");
  return url;
}

let logs: unknown[][] = [];
const originalError = console.error;
beforeEach(() => {
  logs = [];
  console.error = (...args: unknown[]) => logs.push(args);
});
afterEach(() => {
  console.error = originalError;
});

function assertNothingLeaked(response: Response) {
  const text = [response.headers.get("location"), JSON.stringify(logs)].join("\n");
  for (const secret of [FAKE_TOKEN, NEW_SHEET, "測試社", CLUB]) assert.ok(!text.includes(secret));
}

describe("建立資料庫的網址", () => {
  it("公關長、社團還沒有試算表：建立、綁定，導回 ?sheet=ready", async () => {
    const { deps, calls } = setup();
    const response = await handleProvision(post(), deps);
    assert.equal(location(response).search, "?sheet=ready");
    assert.deepEqual(calls.storesFor, ["user-lead"]);
    assert.equal(calls.google, 1);
    assert.deepEqual(calls.completed, [NEW_SHEET]);
    assertNothingLeaked(response);
  });

  it("沒有 Origin 但瀏覽器標示同網站（sec-fetch-site）也接受", async () => {
    const { deps } = setup();
    const response = await handleProvision(post({ "sec-fetch-site": "same-origin" }), deps);
    assert.equal(location(response).search, "?sheet=ready");
  });

  it("別的網站送來的請求：拒絕，連登入資訊都不讀", async () => {
    let read = false;
    const { deps, calls } = setup();
    deps.getCurrentUser = async () => {
      read = true;
      return LEAD;
    };
    const cases: Record<string, string>[] = [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, {}];
    for (const headers of cases) {
      const response = await handleProvision(post(headers), deps);
      assert.equal(location(response).search, "?sheet_error=bad_request");
    }
    assert.equal(read, false);
    assert.equal(calls.google, 0);
  });

  it("沒登入：not_signed_in，不碰資料庫和 Google", async () => {
    const { deps, calls } = setup({ user: null });
    const response = await handleProvision(post(), deps);
    assert.equal(location(response).search, "?sheet_error=not_signed_in");
    assert.deepEqual(calls.storesFor, []);
    assert.equal(calls.tokens + calls.google, 0);
  });

  it("組員或不在名單上：forbidden，不碰資料庫和 Google", async () => {
    for (const user of [
      { id: "user-member", clubId: CLUB, role: "member" as const },
      { id: "user-outsider", clubId: null, role: null },
    ]) {
      const { deps, calls } = setup({ user });
      const response = await handleProvision(post(), deps);
      assert.equal(location(response).search, "?sheet_error=forbidden");
      assert.deepEqual(calls.storesFor, []);
      assert.equal(calls.tokens + calls.google, 0);
    }
  });

  it("讀登入資訊失敗：session_unavailable", async () => {
    const { deps, calls } = setup({ user: new Error("db down") });
    const response = await handleProvision(post(), deps);
    assert.equal(location(response).search, "?sheet_error=session_unavailable");
    assert.equal(calls.google, 0);
  });

  it("社團已經有試算表：直接 ready，不會再建一份", async () => {
    const { deps, calls } = setup({ boundSheet: "existingSheet" });
    const response = await handleProvision(post(), deps);
    assert.equal(location(response).search, "?sheet=ready");
    assert.equal(calls.tokens + calls.google, 0);
  });

  it("Google 回應不明：needs_review，紀錄只有固定代碼", async () => {
    const { deps, calls } = setup({
      google: async () => {
        throw new SpreadsheetCreationError("request_failed", "unknown", "create");
      },
    });
    const response = await handleProvision(post(), deps);
    assert.equal(location(response).search, "?sheet=needs_review");
    assert.deepEqual(calls.reviews, ["creation_unknown"]);
    assert.deepEqual(calls.completed, []);
    assertNothingLeaked(response);
  });

  it("拿社團 token 失敗：authorization_failed，不建表", async () => {
    const { deps, calls } = setup();
    deps.getAccessToken = async () => {
      throw new Error(`refresh failed ${FAKE_TOKEN}`);
    };
    const response = await handleProvision(post(), deps);
    assert.equal(location(response).search, "?sheet_error=authorization_failed");
    assert.equal(calls.google, 0);
    assertNothingLeaked(response);
  });
});
