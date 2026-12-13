import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createSheetsTransport, describeSheetsError, SheetsError, type SheetCell } from "../transport.ts";
import { STAGING_COLUMNS } from "../../washing/staging.ts";

// 只有離線 placeholder；不使用真實 OAuth 憑證或真實試算表 ID。
const spreadsheetId = "offline-sheet";
const range = "'5. 舊資料暫存'!A3:AI";
const json = (value: unknown, status = 200) => Response.json(value, { status });

function client(fetcher: typeof fetch, getAccessToken = async () => "offline-placeholder") {
  return createSheetsTransport({ spreadsheetId, getAccessToken }, fetcher);
}

function isSheetsError(code: SheetsError["code"], outcome: SheetsError["writeOutcome"], status?: number) {
  return (error: unknown) => {
    assert.ok(error instanceof SheetsError);
    assert.equal(error.code, code);
    assert.equal(error.writeOutcome, outcome);
    assert.equal(error.status, status);
    return true;
  };
}

describe("Sheets HTTP 讀寫底層（完全離線）", () => {
  it("讀取時編碼分頁與範圍、不快取、不把憑證放進 URL", async () => {
    const sheets = client(async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://sheets.googleapis.com");
      assert.equal(decodeURIComponent(url.pathname), `/v4/spreadsheets/${spreadsheetId}/values/${range}`);
      assert.equal(url.searchParams.get("majorDimension"), "ROWS");
      assert.equal(url.toString().includes("offline-placeholder"), false);
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer offline-placeholder");
      assert.equal(init?.cache, "no-store");
      assert.equal(init?.redirect, "error");
      assert.ok(init?.signal instanceof AbortSignal);
      assert.equal(init?.method, "GET");
      assert.equal(init?.body, undefined);
      return json({ range, values: [["甲", 0, false], [], ["乙"]] });
    });
    assert.deepEqual(await sheets.readValues(range), [["甲", 0, false], [], ["乙"]]);
  });

  it("空範圍省略 values 時回傳空陣列", async () => {
    assert.deepEqual(await client(async () => json({ range })).readValues(range), []);
  });

  it("35 欄原文使用 RAW 完整新增，保留公式樣式字串，並只回報結果摘要", async () => {
    const rows: SheetCell[][] = [STAGING_COLUMNS.map((column) =>
      column === "廠商名稱" ? '=HYPERLINK("https://example.invalid", "舊資料")' : `原文：${column}`,
    )];
    const sheets = client(async (input, init) => {
      const url = new URL(String(input));
      assert.ok(url.pathname.endsWith(":append"));
      assert.equal(url.searchParams.get("valueInputOption"), "RAW");
      assert.equal(url.searchParams.get("insertDataOption"), "INSERT_ROWS");
      assert.equal(url.searchParams.get("includeValuesInResponse"), "false");
      assert.equal(init?.method, "POST");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.values[0].length, 35);
      assert.deepEqual(body, { range, majorDimension: "ROWS", values: rows });
      return json({ spreadsheetId, updates: { updatedRange: "'5. 舊資料暫存'!A3:AI3", updatedRows: 1 } });
    });
    assert.deepEqual(await sheets.appendRows(range, rows), {
      updatedRange: "'5. 舊資料暫存'!A3:AI3", updatedRows: 1,
    });
  });

  it("每次操作重新取得憑證，不沿用第一次的值", async () => {
    let count = 0;
    const sheets = client(async (_input, init) => {
      assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer offline-${count}`);
      return json({ range });
    }, async () => `offline-${++count}`);
    await sheets.readValues(range);
    await sheets.readValues(range);
    assert.equal(count, 2);
  });

  it("缺少授權或授權層拋錯時不發出 HTTP，也不外洩原始例外", async () => {
    const fetcher: typeof fetch = async () => assert.fail("不得呼叫 Google");
    for (const getToken of [async () => "", async () => { throw new Error("private detail"); }]) {
      await assert.rejects(client(fetcher, getToken).appendRows(range, [["甲"]]),
        isSheetsError("authorization", "not_attempted"));
    }
  });

  it("非法 ID、空範圍、空批次與非有限數字在發出請求前擋下", async () => {
    const fetcher: typeof fetch = async () => assert.fail("不得呼叫 Google");
    assert.throws(() => createSheetsTransport({ spreadsheetId: "../other", getAccessToken: async () => "" }, fetcher), SheetsError);
    const sheets = client(fetcher);
    await assert.rejects(sheets.readValues(" "), isSheetsError("invalid_input", "not_attempted"));
    for (const rows of [[], [[]], [[NaN]], [[Infinity]], [new Array<SheetCell>(1)], new Array<SheetCell[]>(1)]) {
      await assert.rejects(sheets.appendRows(range, rows), isSheetsError("invalid_input", "not_attempted"));
    }
  });

  it("401／403 只回報狀態，不把 Google 錯誤內容加入例外", async () => {
    for (const status of [401, 403]) {
      const sheets = client(async () => json({ error: "private detail" }, status));
      await assert.rejects(sheets.appendRows(range, [["甲"]]), (error: unknown) => {
        isSheetsError("authorization", "rejected", status)(error);
        assert.ok(error instanceof Error);
        assert.equal(error.message.includes("private detail"), false);
        assert.equal(error.cause, undefined);
        return true;
      });
    }
  });

  it("寫入斷線、408、5xx 均標結果不明，且不重試", async () => {
    for (const status of [null, 408, 500, 503]) {
      let requests = 0;
      const sheets = client(async () => {
        requests++;
        if (status === null) throw new Error("private detail");
        return json({}, status);
      });
      await assert.rejects(sheets.appendRows(range, [["甲"]]),
        isSheetsError("request_failed", "unknown", status ?? undefined));
      assert.equal(requests, 1);
    }
  });

  it("429 配額不足直接回報，不自行重送", async () => {
    let requests = 0;
    const sheets = client(async () => { requests++; return json({}, 429); });
    await assert.rejects(sheets.appendRows(range, [["甲"]]), isSheetsError("request_failed", "rejected", 429));
    assert.equal(requests, 1);
  });

  it("成功回應缺結果、列數不符或試算表不符時不能宣稱寫入成功", async () => {
    for (const result of [{}, { spreadsheetId, updates: { updatedRange: range, updatedRows: 2 } },
      { spreadsheetId: "other-sheet", updates: { updatedRange: range, updatedRows: 1 } }]) {
      await assert.rejects(client(async () => json(result)).appendRows(range, [["甲"]]),
        isSheetsError("invalid_response", "unknown"));
    }
  });

  it("非 JSON 回應：讀取報格式錯誤，寫入報結果不明", async () => {
    const sheets = client(async () => new Response("not json"));
    await assert.rejects(sheets.readValues(range), isSheetsError("invalid_response", "not_attempted"));
    await assert.rejects(sheets.appendRows(range, [["甲"]]), isSheetsError("invalid_response", "unknown"));
  });

  it("不接受物件儲存格等不符合 Google ValueRange 的資料", async () => {
    for (const values of [null, [[{ text: "甲" }]]]) {
      await assert.rejects(client(async () => json({ range, values })).readValues(range),
        isSheetsError("invalid_response", "not_attempted"));
    }
  });

  it("等待憑證期間，呼叫端改動原陣列不影響送出的批次", async () => {
    const rows = [["甲"]];
    const sheets = client(async (_input, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)).values, [["甲"]]);
      return json({ spreadsheetId, updates: { updatedRange: range, updatedRows: 1 } });
    }, async () => { rows[0][0] = "乙"; return "offline-placeholder"; });
    await sheets.appendRows(range, rows);
  });
});

describe("Sheets 覆寫指定儲存格（updateRanges，完全離線）", () => {
  const data = [
    { range: "'1. 廠商'!H5", values: [['=IMPORTXML("x")']] },
    { range: "'1. 廠商'!L5:M5", values: [["是", "備註"]] },
  ];

  it("一次 values:batchUpdate、RAW、不回傳內容；確認更新的格數對得上", async () => {
    let calls = 0;
    const sheets = client(async (input, init) => {
      calls++;
      const url = new URL(String(input));
      assert.equal(url.pathname, `/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`);
      assert.equal(init?.method, "POST");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.valueInputOption, "RAW");
      assert.equal(body.includeValuesInResponse, false);
      assert.deepEqual(body.data, data.map((item) => ({ ...item, majorDimension: "ROWS" })));
      return json({ spreadsheetId, totalUpdatedCells: 3 });
    });
    assert.deepEqual(await sheets.updateRanges(data), { updatedCells: 3 });
    assert.equal(calls, 1);
  });

  it("格數不符、回應不完整：結果不明；5xx：不明；4xx：被拒", async () => {
    for (const result of [{ spreadsheetId, totalUpdatedCells: 2 }, {}, { spreadsheetId: "other", totalUpdatedCells: 3 }]) {
      await assert.rejects(client(async () => json(result)).updateRanges(data), isSheetsError("invalid_response", "unknown"));
    }
    await assert.rejects(client(async () => json({}, 503)).updateRanges(data), isSheetsError("request_failed", "unknown", 503));
    await assert.rejects(client(async () => json({}, 400)).updateRanges(data), isSheetsError("request_failed", "rejected", 400));
    await assert.rejects(client(async () => { throw new Error("offline"); }).updateRanges(data), isSheetsError("request_failed", "unknown"));
  });

  it("輸入不合格：不送出請求", async () => {
    const sheets = client(async () => assert.fail("不應送出"));
    for (const bad of [[], [{ range: "", values: [["a"]] }], [{ range: "'1. 廠商'!A1", values: [] }],
      [{ range: "'1. 廠商'!A1", values: [[{}]] }]]) {
      await assert.rejects(sheets.updateRanges(bad as never), isSheetsError("invalid_input", "not_attempted"));
    }
  });
});

describe("Sheets 錯誤的 status／reason（給 log 用，完全離線）", () => {
  const googleError = (status: number, error: Record<string, unknown>) => async () => json({ error }, status);

  it("保留 Google 回的 HTTP status 與 errors[0].reason，不保留 message", async () => {
    const sheets = client(googleError(429, {
      code: 429, status: "RESOURCE_EXHAUSTED", message: "private detail 全家",
      errors: [{ reason: "rateLimitExceeded", message: "private detail" }],
    }));
    await assert.rejects(sheets.readValues(range), (error: unknown) => {
      isSheetsError("request_failed", "not_attempted", 429)(error);
      assert.ok(error instanceof SheetsError);
      assert.equal(error.reason, "rateLimitExceeded");
      assert.deepEqual(describeSheetsError(error), { code: "request_failed", status: 429, reason: "rateLimitExceeded" });
      assert.equal(JSON.stringify(describeSheetsError(error)).includes("private"), false);
      assert.equal(error.message.includes("private"), false);
      return true;
    });
  });

  it("沒有 errors 時改用 details 的 reason，再沒有就用 error.status", async () => {
    await assert.rejects(client(googleError(403, {
      status: "PERMISSION_DENIED", details: [{ "@type": "x" }, { reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
    })).readValues(range), (error: unknown) =>
      error instanceof SheetsError && error.code === "authorization" && error.reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT");
    await assert.rejects(client(googleError(404, { status: "NOT_FOUND", message: "x" })).readValues(range),
      (error: unknown) => error instanceof SheetsError && error.status === 404 && error.reason === "NOT_FOUND");
  });

  it("回應不是 JSON、或 reason 不像代號（中文、空白、網址、過長）：reason 留空", async () => {
    const bodies = [
      async () => new Response("<html>private</html>", { status: 500 }),
      googleError(500, { errors: [{ reason: "儲存格 全家" }] }),
      googleError(500, { errors: [{ reason: "has space" }] }),
      googleError(500, { status: "https://example.invalid/x" }),
      googleError(500, { status: "A".repeat(65) }),
    ];
    for (const fetcher of bodies) {
      await assert.rejects(client(fetcher).readValues(range), (error: unknown) => {
        isSheetsError("request_failed", "not_attempted", 500)(error);
        assert.equal((error as SheetsError).reason, undefined);
        return true;
      });
    }
  });

  it("fetch 例外只留 name（AbortError、TimeoutError、TypeError），不留訊息或原始例外", async () => {
    for (const thrown of [new DOMException("private detail", "AbortError"),
      new DOMException("private detail", "TimeoutError"), new TypeError("private detail")]) {
      await assert.rejects(client(async () => { throw thrown; }).readValues(range), (error: unknown) => {
        isSheetsError("request_failed", "not_attempted")(error);
        assert.ok(error instanceof SheetsError);
        assert.equal(error.reason, thrown.name);
        assert.equal(error.cause, undefined);
        assert.equal(JSON.stringify(describeSheetsError(error)).includes("private"), false);
        return true;
      });
    }
    // 丟出的不是 Error（例如字串）：不留任何東西
    await assert.rejects(client(async () => { throw "private detail"; }).readValues(range),
      (error: unknown) => error instanceof SheetsError && error.reason === undefined);
  });

  it("不是 SheetsError 的錯誤：摘要只有 unknown", () => {
    assert.deepEqual(describeSheetsError(new Error("private detail")), { code: "unknown" });
  });
});
