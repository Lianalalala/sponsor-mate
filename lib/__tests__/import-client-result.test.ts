import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasImportCounts, importProblem, IMPORT_REVIEW_MESSAGE } from "../import/client-result.ts";

describe("匯入前端回應：停止誤重送，不冒充持久化取消", () => {
  for (const [status, code] of [[409, "needs_review"], [502, "write_unconfirmed"], [409, "busy"], [409, "already_done"]] as const) {
    it(`${status} ${code} 即使在 dry-run 讀到也維持待核對`, () => {
      const result = importProblem({ ok: false, code, message: "請再試一次", error: "請再試一次" }, status, false);
      assert.equal(result.kind, "needs_review");
      assert.equal(result.message, IMPORT_REVIEW_MESSAGE);
      assert.ok(result.message.includes("請勿再次送出") && result.message.includes("不會解除保留"));
      assert.ok(!result.message.includes("請再試一次"));
    });
  }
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
