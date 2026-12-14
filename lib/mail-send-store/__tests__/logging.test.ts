// 只呼叫 logging／錯誤分類純函式；測試標記皆為虛構，不連 Google 或 Neon。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { codeForDbError, logSendError } from "../reserve.ts";

const STAGE = "交易A（登記寄送）";
const MARKERS = [
  "OFFLINE_FAKE_TOKEN_DO_NOT_USE", "offline-private@example.invalid",
  "OFFLINE_PRIVATE_MAIL_BODY", "postgresql://offline:FAKE_PASSWORD@example.invalid/offline",
];
const PRIVATE_TEXT = MARKERS.join("\n");

function capture(stage: string, error: unknown): unknown[][] {
  const calls: unknown[][] = [];
  const original = console.error;
  try {
    console.error = (...args: unknown[]) => { calls.push(args); };
    assert.equal(logSendError(stage, error), undefined);
  } finally { console.error = original; }
  const output = JSON.stringify(calls);
  for (const marker of MARKERS) assert.ok(!output.includes(marker), "private marker entered log output");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "mail-send: failure");
  assert.deepEqual(Object.keys(calls[0][1] as object), ["stage", "category", "code"]);
  return calls;
}

describe("寄件 Log 僅輸出固定白名單", () => {
  it("已知資料庫錯誤保留階段、分類與代碼，丟掉原始例外的其餘欄位", () => {
    const error = Object.assign(new Error(PRIVATE_TEXT), {
      code: "23505", constraint: PRIVATE_TEXT, stack: PRIVATE_TEXT, status: PRIVATE_TEXT,
      cause: new Error(PRIVATE_TEXT), detail: PRIVATE_TEXT,
    });
    assert.deepEqual(capture(STAGE, error), [["mail-send: failure", { stage: STAGE, category: "Error", code: "23505" }]]);
  });

  for (const key of ["message", "name", "code", "constraint", "stack"] as const) {
    it(`Error.${key} 含虛構 Token、Email、正文及連線資訊時均不輸出`, () => {
      const error = Object.assign(new Error("offline failure"), { code: "23505" });
      Object.defineProperty(error, key, { value: PRIVATE_TEXT, configurable: true });
      assert.deepEqual(capture(STAGE, error), [["mail-send: failure", {
        stage: STAGE, category: key === "name" ? "unknown" : "Error", code: key === "code" ? "unknown" : "23505",
      }]]);
    });
  }

  it("所有現有呼叫點的固定階段仍可辨識", () => {
    const stages = new Set<string>();
    for (const file of ["reserve.ts", "dispatch.ts", "http.ts", "writeback.ts"]) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      for (const match of source.matchAll(/logSendError\("([^"]+)"/gu)) stages.add(match[1]);
    }
    assert.equal(stages.size, 10);
    for (const stage of stages) {
      assert.deepEqual(capture(stage, new Error(PRIVATE_TEXT)), [["mail-send: failure", {
        stage, category: "Error", code: "unknown",
      }]]);
    }
  });

  it("已知 Google／Token／網路錯誤仍有安全診斷代碼", () => {
    for (const [name, code] of [["SheetsError", "authorization"], ["ClubTokenError", "revoked"], ["Error", "ECONNRESET"]]) {
      assert.deepEqual(capture(STAGE, { name, code, message: PRIVATE_TEXT }), [["mail-send: failure", {
        stage: STAGE, category: name, code,
      }]]);
    }
  });

  it("未知或污染的階段、分類、代碼不因符合字形或已知前綴而放行", () => {
    for (const value of [PRIVATE_TEXT, "UnlistedError", "__proto__", "constructor", "toString", "23505_EXTRA", "Error\n", "authorization "]) {
      assert.deepEqual(capture(value, { name: value, code: value }), [["mail-send: failure", {
        stage: "unknown", category: "unknown", code: "unknown",
      }]]);
    }
  });

  it("空值、字串例外與非字串欄位不會被轉成文字或輸出原始物件", () => {
    const unsafe = { toString: () => assert.fail("must not coerce external values"), secret: PRIVATE_TEXT };
    for (const error of [null, undefined, PRIVATE_TEXT, 23505, Symbol("offline"), { name: unsafe, code: unsafe }]) {
      assert.deepEqual(capture(STAGE, error), [["mail-send: failure", {
        stage: STAGE, category: "unknown", code: "unknown",
      }]]);
    }
  });

  it("從不讀取 message、stack、constraint，也不序列化原始例外", () => {
    const error = { name: "Error", code: "23514", toJSON: () => assert.fail("must not serialize error") };
    for (const key of ["message", "stack", "constraint", "status", "cause"]) {
      Object.defineProperty(error, key, { get: () => assert.fail(`must not read ${key}`) });
    }
    assert.deepEqual(capture(STAGE, error), [["mail-send: failure", { stage: STAGE, category: "Error", code: "23514" }]]);
  });

  it("無法讀取的 name／code 不會讓 log 改變錯誤回傳流程", () => {
    const error = new Proxy({}, { get: () => { throw new Error(PRIVATE_TEXT); } });
    assert.deepEqual(capture(STAGE, error), [["mail-send: failure", { stage: STAGE, category: "unknown", code: "unknown" }]]);
  });

  it("紀錄不改動原始錯誤或既有資料庫錯誤回傳分類", () => {
    for (const [code, constraint, expected] of [
      ["23505", "mail_send_attempt_request_key", "duplicate_request"],
      ["23505", "mail_send_attempt_one_open_or_sent", "attempt_pending"],
      ["23514", "mail_send_attempt_approved", "digest_mismatch"],
    ]) {
      const error = Object.freeze({ name: "Error", code, constraint, message: PRIVATE_TEXT });
      assert.equal(codeForDbError(error), expected);
      capture(STAGE, error);
      assert.equal(codeForDbError(error), expected);
      assert.equal(error.message, PRIVATE_TEXT);
    }
  });
});
