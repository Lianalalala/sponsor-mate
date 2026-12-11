import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";
import { VENDOR_COLUMNS } from "../washing/write-plan.ts";

// 執行正式 handler；OAuth、Session 後的可信 access、DB 與 Sheets 全部離線注入。
function handler(failure: "advance" | "complete") {
  const calls: string[] = [];
  class UserFacingError extends Error {}
  class SheetsError extends Error {}
  class ExistingSheetError extends Error {}
  const store = {
    reserve: async () => { calls.push("reserve"); return { status: "reserved", id: "offline-batch" }; },
    advance: async () => { calls.push("advance"); if (failure === "advance") throw new Error("private db response"); },
    complete: async () => { calls.push("complete"); if (failure === "complete") throw new Error("private db response"); },
    markNeedsReview: async (_id: string, reason: string) => { calls.push(reason); },
  };
  const modules: Record<string, unknown> = {
    "../club-connect/deps.ts": { readClubConnectConfig: () => ({ baseUrl: "https://offline.invalid" }) },
    "../db/index.ts": { getDb: () => ({}) },
    "../import/batch-store.ts": { dbBatchStore: () => store },
    "../import/club-sheet.ts": { openClubSheet: async () => ({ status: "ok", spreadsheetId: "offline-sheet", client: {
      appendRows: async () => { calls.push("append"); },
    } }) },
    "../sheets/existing-read.ts": { ExistingSheetError, readExistingSheets: async () => ({ vendors: [] }) },
    "../sheets/schema.ts": { SHEET_NAMES: { vendors: "1. 廠商" } },
    "../sheets/transport.ts": { SheetsError },
    "../washing/http.ts": { UserFacingError, readUpload: async () => ({ form: new FormData() }), pickSheet: () => ({ sheet: { table: { headers: ["廠商名稱"], rows: [["離線測試"]] } } }) },
    "../washing/write-plan.ts": { VENDOR_COLUMNS },
    "./plan.ts": { validateMapping: () => ({}), planVendorImport: () => ({ create: [Object.fromEntries(VENDOR_COLUMNS.map(c => [c, "離線測試"]))], stats: { created: 1 } }) },
  };
  const compiled = { exports: {} as { commitVendorFile?: (request: Request, access: unknown) => Promise<Response> } };
  const code = ts.transpileModule(readFileSync(new URL("../vendor-import/http.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", "console", code)((name: string) => {
    assert.ok(name in modules, `未授權外部依賴 ${name}`); return modules[name];
  }, compiled, compiled.exports, { error: () => {} });
  return { calls, commit: compiled.exports.commitVendorFile! };
}

describe("①已 append 但 Neon 批次保存失敗，不回假成功", () => {
  for (const failure of ["advance", "complete"] as const) {
    it(`${failure}失敗回502／待核對，不重複 append 或洩漏原始錯誤`, async () => {
      const h = handler(failure);
      const response = await h.commit(new Request("https://offline.invalid/api/import/vendors/commit", {
        method: "POST", headers: { Origin: "https://offline.invalid" },
      }), { allowed: true, user: { id: "offline-user", clubId: "offline-club", role: "pr_lead", email: "fixture@example.invalid" } });
      assert.equal(response.status, 502);
      const body = await response.json(); assert.equal(body.ok, false); assert.equal(body.code, "write_unconfirmed");
      assert.equal(h.calls.filter(c => c === "append").length, 1);
      assert.ok(h.calls.indexOf("reserve") < h.calls.indexOf("append"));
      assert.ok(h.calls.includes("progress_unrecorded_vendors_create"));
      assert.ok(!JSON.stringify(body).includes("private"));
    });
  }
});
