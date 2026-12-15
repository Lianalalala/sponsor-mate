import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasImportCounts, IMPORT_ALREADY_DONE_MESSAGE, IMPORT_BUSY_MESSAGE, importProblem, IMPORT_REVIEW_MESSAGE } from "../import/client-result.ts";

describe("匯入前端回應：停止誤重送，不冒充持久化取消", () => {
  for (const [status, code] of [[409, "needs_review"], [502, "write_unconfirmed"]] as const) {
    it(`${status} ${code} 即使在 dry-run 讀到也維持待核對，並指向「核對這一批」`, () => {
      const result = importProblem({ ok: false, code, message: "請再試一次", error: "請再試一次" }, status, false);
      assert.equal(result.kind, "needs_review");
      assert.equal(result.message, IMPORT_REVIEW_MESSAGE);
      assert.ok(result.message.includes("核對這一批"));
      assert.ok(!result.message.includes("不會解除" + "保留"), "不再出現讓人無路可走的訊息");
      assert.ok(!result.message.includes("請再試一次"));
    });
  }
  it("busy（另一批正在寫）、already_done（這批寫過了）各有自己的說法，不是「需要核對」（F1）", () => {
    const busy = importProblem({ ok: false, code: "busy" }, 409, true);
    assert.deepEqual([busy.kind, busy.message], ["busy", IMPORT_BUSY_MESSAGE]);
    const done = importProblem({ ok: false, code: "already_done" }, 409, true);
    assert.deepEqual([done.kind, done.message], ["already_done", IMPORT_ALREADY_DONE_MESSAGE]);
    for (const message of [busy.message, done.message]) assert.ok(!message.includes("核對"));
  });
  it("缺 migration、保留失敗：伺服器保證還沒寫入，顯示伺服器的訊息（F1）", () => {
    for (const code of ["schema_outdated", "reserve_failed"]) {
      const result = importProblem({ ok: false, code, message: "系統資料庫需要更新" }, 503, true);
      assert.deepEqual([result.kind, result.message], ["error", "系統資料庫需要更新"]);
    }
  });
  it("寫入中斷、5xx、200 空／不完整回應都屬待核對，不將讀取失敗當成沒寫入", () => {
    for (const [data, status] of [[null, 0], [{ error: "請再試一次" }, 500], [null, 200], [{ ok: true }, 200]] as const) {
      assert.equal(importProblem(data, status, true).kind, "needs_review");
    }
    assert.equal(importProblem(null, 0, false).kind, "error", "讀檔失敗尚未開始寫入，不假稱有待核對寄件");
  });
  it("寫入前的明確登入／權限／資料變更失敗保留訊息與有效列號", () => {
    assert.deepEqual(importProblem({ code: "changed", message: "資料已變更，請重新確認", rows: [2, 3, -1, "4", 0, null] }, 409, true),
      { kind: "error", message: "資料已變更，請重新確認", rows: [2, 3] });
    assert.equal(importProblem({ error: "只有公關長可以匯入" }, 403, true).message, "只有公關長可以匯入");
    assert.equal(importProblem({ error: "請先登入" }, 401, true).kind, "error");
  });
  it("完整非負整數計數才可顯示完成，空／部分／負數／字串不構成成功", () => {
    const fields = ["events", "vendorsCreated", "vendorsUpdated", "records", "staging"];
    assert.equal(hasImportCounts({ events: 0, vendorsCreated: 1, vendorsUpdated: 0, records: 0, staging: 1 }, fields), true);
    for (const value of [null, {}, { events: 1 }, { events: -1 }, { events: "1" }, { events: NaN }]) {
      assert.equal(hasImportCounts(value, fields), false);
    }
  });
});
