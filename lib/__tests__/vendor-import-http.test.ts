import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import ts from "typescript";
import type { CurrentUser } from "../current-member.ts";
import * as existingRead from "../sheets/existing-read.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsError, type SheetCell } from "../sheets/transport.ts";
import * as vendorPlan from "../vendor-import/plan.ts";
import { EVENT_COLUMNS, RECORD_COLUMNS, VENDOR_COLUMNS } from "../washing/write-plan.ts";

const USER: CurrentUser = { id: "offline-user", clubId: "offline-club", role: "pr_lead", email: "fixture@example.invalid", name: "Fixture" };
type Tables = Record<"vendors" | "events" | "records", SheetCell[][]>;
const emptyTables = (): Tables => ({ vendors: [[...VENDOR_COLUMNS], ["說明"]],
  events: [[...EVENT_COLUMNS], ["說明"]], records: [[...RECORD_COLUMNS], ["說明"]] });
type Options = {
  tables?: Tables; name?: string; dryRun?: boolean;
  afterReserve?: () => void | Promise<void>;
  changedBinding?: boolean; readFailure?: boolean; failReview?: boolean; writeUnknown?: boolean;
  currentUser?: CurrentUser | null;
};

const originalFetch = globalThis.fetch;
beforeEach(() => { globalThis.fetch = async () => { throw new Error("No real network allowed in vendor import tests"); }; });
afterEach(() => { globalThis.fetch = originalFetch; });

// 執行正式 handler；OAuth、Session 後的可信 access、DB 與 Sheets 全部離線注入。
function handler(failure?: "advance" | "complete", options: Options = {}) {
  const calls: string[] = [];
  const tables = options.tables ?? emptyTables();
  let reserved = false;
  let state: "open" | "in_progress" | "needs_review" | "completed" = "open";
  class UserFacingError extends Error {
    readonly status: number;
    constructor(message: string, status = 400) { super(message); this.status = status; }
  }
  const store = {
    reserve: async () => {
      calls.push("reserve");
      if (state === "needs_review" || state === "in_progress") return { status: "busy", batchStatus: state, batchId: "offline-batch" };
      if (state === "completed") return { status: "already_done" };
      await options.afterReserve?.(); reserved = true; state = "in_progress";
      return { status: "reserved", id: "offline-batch" };
    },
    advance: async () => { calls.push("advance"); if (failure === "advance") throw new Error("private db response"); },
    complete: async () => { calls.push("complete"); if (failure === "complete") throw new Error("private db response"); state = "completed"; },
    markNeedsReview: async (_id: string, reason: string) => {
      calls.push(reason); if (options.failReview) throw new Error("private db response"); state = "needs_review";
    },
  };
  const client = {
    readValues: async (range: string) => {
      const key = (Object.keys(tables) as (keyof Tables)[]).find((k) => range === `'${SHEET_NAMES[k]}'`)!;
      assert.ok(key); calls.push(`read ${key}`);
      if (reserved && options.readFailure && key === "records") throw new Error("private google response");
      return tables[key].map((row) => [...row]);
    },
    appendRows: async (range: string, rows: SheetCell[][]) => {
      assert.equal(range, `'${SHEET_NAMES.vendors}'`);
      calls.push("append");
      if (options.writeUnknown) throw new SheetsError("request_failed", "unknown");
      tables.vendors.push(...rows.map((row) => [...row]));
    },
  };
  const form = new FormData();
  form.set("mapping", JSON.stringify(Object.fromEntries(vendorPlan.IMPORT_FIELDS.map((f) => [f, f === "廠商名稱" ? 0 : null]))));
  if (options.dryRun) form.set("dryRun", "1");
  const modules: Record<string, unknown> = {
    "../club-connect/deps.ts": { readClubConnectConfig: () => ({ baseUrl: "https://offline.invalid" }) },
    "../db/index.ts": { getDb: () => ({}) },
    "../import/batch-store.ts": { dbBatchStore: () => store },
    "../import/club-sheet.ts": { openClubSheet: async (user: CurrentUser) => {
      assert.equal(user.clubId, USER.clubId); calls.push("open");
      return { status: "ok", spreadsheetId: reserved && options.changedBinding ? "another-sheet" : "offline-sheet", client };
    } },
    "../current-member.ts": { checkImportAccess: async () => {
      calls.push("access");
      const user = "currentUser" in options ? options.currentUser : USER;
      return user?.role === "pr_lead" && user.clubId ? { allowed: true, user } : { allowed: false, status: 403 };
    } },
    "../sheets/existing-read.ts": existingRead,
    "../sheets/schema.ts": { SHEET_NAMES },
    "../sheets/transport.ts": { SheetsError },
    "../washing/http.ts": { UserFacingError, readUpload: async () => ({ form }), pickSheet: () => ({ sheet: { table: { headers: ["廠商名稱"], rows: [[options.name ?? "離線測試"]] } } }) },
    "../washing/write-plan.ts": { VENDOR_COLUMNS },
    "./plan.ts": vendorPlan,
  };
  const compiled = { exports: {} as { commitVendorFile?: (request: Request, access: unknown) => Promise<Response> } };
  const code = ts.transpileModule(readFileSync(new URL("../vendor-import/http.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", "console", code)((name: string) => {
    assert.ok(name in modules, `未授權外部依賴 ${name}`); return modules[name];
  }, compiled, compiled.exports, { error: () => {} });
  return { calls, tables, state: () => state, commit: compiled.exports.commitVendorFile! };
}

const post = (origin = "https://offline.invalid") => new Request("https://offline.invalid/api/import/vendors/commit", {
  method: "POST", headers: { Origin: origin },
});
const access = (user: CurrentUser = USER) => ({ allowed: true, user });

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

describe("廠商匯入：持久化保留後重新核對", () => {
  it("正常重讀①②③並重查可信身分與 binding，第一次寫入前已完成保留後讀取", async () => {
    const h = handler();
    const response = await h.commit(post(), access());
    assert.equal(response.status, 200);
    assert.deepEqual(h.calls.slice(0, 10), ["open", "read vendors", "read events", "read records", "reserve",
      "access", "open", "read vendors", "read events", "read records"]);
    assert.equal(h.calls.filter((c) => c === "append").length, 1);
    assert.equal(h.state(), "completed");
  });

  it("兩個請求交錯：A 讀完，B 保留並完成，A 取得保留後停止過期 ID 計畫", { timeout: 3000 }, async () => {
    const tables = emptyTables();
    let signalA!: () => void;
    let releaseA!: () => void;
    const aRead = new Promise<void>((resolve) => { signalA = resolve; });
    const bDone = new Promise<void>((resolve) => { releaseA = resolve; });
    const order: string[] = [];
    const a = handler(undefined, { tables, name: "A 廠商", afterReserve: async () => {
      order.push("A read"); signalA(); await bDone; order.push("A reserved");
    } });
    const b = handler(undefined, { tables, name: "B 廠商" });
    const pendingA = a.commit(post(), access());
    await aRead;
    assert.equal((await b.commit(post(), access())).status, 200);
    order.push("B completed"); releaseA();
    const response = await pendingA;
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "needs_review");
    assert.deepEqual(order, ["A read", "B completed", "A reserved"]);
    assert.ok(!a.calls.includes("append"));
    assert.equal(b.calls.filter((c) => c === "append").length, 1);
    assert.equal(tables.vendors.length, 3);
    assert.equal(a.state(), "needs_review");
  });

  for (const key of ["vendors", "events", "records"] as const) {
    it(`保留期間 ${key} 資料改變（含同名廠商）：零 append，不偷偷接受新的計畫`, async () => {
      const tables = emptyTables();
      const h = handler(undefined, { tables, afterReserve: () => {
        if (key === "vendors") tables.vendors.push(VENDOR_COLUMNS.map((c) =>
          c === "廠商ID" ? "V-0001" : c === "廠商名稱" ? "離線測試" : ""));
        if (key === "events") tables.events.push(EVENT_COLUMNS.map((c) => c === "活動ID" ? "E-0001" : ""));
        if (key === "records") tables.records.push(RECORD_COLUMNS.map((c) => c === "往來ID" ? "R-0001" : ""));
      } });
      const response = await h.commit(post(), access());
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, "needs_review");
      assert.ok(!h.calls.includes("append"));
      assert.ok(h.calls.includes("prewrite_plan_changed"));
      assert.equal(h.state(), "needs_review");
    });
  }

  for (const options of [
    { readFailure: true }, { changedBinding: true }, { currentUser: null },
    { currentUser: { ...USER, role: "member" as const } }, { currentUser: { ...USER, clubId: "other-club" } },
    { currentUser: { ...USER, id: "other-user" } },
  ]) {
    it(`保留後讀取／綁定／權限不可信就停止：${JSON.stringify(options)}`, async () => {
      const h = handler(undefined, options);
      const response = await h.commit(post(), access());
      assert.equal(response.status, 409);
      const body = await response.json();
      assert.equal(body.code, "needs_review");
      assert.ok(!h.calls.includes("append"));
      assert.equal(h.state(), "needs_review");
      assert.ok(!JSON.stringify(body).includes("private"));
      assert.ok(!JSON.stringify(body).includes("offline-sheet"));
    });
  }

  it("保留後①缺 ID／②標題不符／③讀取不完整，不能把缺資料當成空表", async () => {
    for (const key of ["vendors", "events", "records"] as const) {
      const tables = emptyTables();
      const h = handler(undefined, { tables, afterReserve: () => {
        if (key === "vendors") tables.vendors.push(["", "private vendor"]);
        else tables[key] = [];
      } });
      const response = await h.commit(post(), access());
      assert.equal(response.status, 409);
      assert.ok(!h.calls.includes("append"));
      assert.equal(h.state(), "needs_review");
    }
  });

  it("待核對保存失敗仍不寫、不釋放 in_progress", async () => {
    const h = handler(undefined, { changedBinding: true, failReview: true });
    assert.equal((await h.commit(post(), access())).status, 409);
    assert.ok(!h.calls.includes("append"));
    assert.equal(h.state(), "in_progress");
  });

  it("unknown 只寫一次；後續請求受持久化待核對擋住", async () => {
    const h = handler(undefined, { writeUnknown: true });
    await assert.rejects(h.commit(post(), access()), (error: unknown) => error instanceof Error && !error.message.includes("private"));
    assert.equal(h.state(), "needs_review");
    await assert.rejects(h.commit(post(), access()));
    assert.equal(h.calls.filter((c) => c === "append").length, 1);
    assert.ok(h.calls.includes("write_failed_vendors_create_unknown"));
  });

  it("dryRun 不保留也不寫；沒有權限或跨來源的請求連 Sheet 都不開", async () => {
    const preview = handler(undefined, { dryRun: true });
    assert.equal((await preview.commit(post(), access())).status, 200);
    assert.ok(!preview.calls.includes("reserve"));
    assert.ok(!preview.calls.includes("append"));
    for (const [request, user] of [[post("https://other.invalid"), USER], [post(), { ...USER, role: "member" }],
      [post(), { ...USER, clubId: null }]] as const) {
      const h = handler();
      await assert.rejects(h.commit(request, access(user as CurrentUser)));
      assert.deepEqual(h.calls, []);
    }
  });
});
