import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { catalogDisplayValue, contactStopLabel, loadWorkspaceCatalog, selectCatalogRows, type WorkspaceCatalogDeps } from "../catalog-core.ts";
import { resolveSheetsConnection, SheetsConnectionError, type SheetsConnectionDeps } from "../../sheets/connection-core.ts";
import { createSheetsTransport } from "../../sheets/transport.ts";
import { SHEET_DEFINITIONS, SHEET_NAMES } from "../../sheets/schema.ts";
import type { SheetCell } from "../../sheets/transport.ts";
import type { CurrentUser } from "../../current-member.ts";

function harness() {
  let user: CurrentUser | null = { id: "fixture-user-lead", email: "lead@example.invalid", name: "測試公關長", clubId: "fixture-club", role: "pr_lead" };
  const tables = new Map<string, SheetCell[][]>();
  for (const sheet of SHEET_DEFINITIONS) tables.set(`'${sheet.title}'`, [[...sheet.columns], sheet.columns.map(() => "fixture note")]);
  function append(title: string, values: Record<string, string>) {
    const sheet = SHEET_DEFINITIONS.find(s => s.title === title)!;
    tables.get(`'${title}'`)!.push(sheet.columns.map(c => values[c] ?? ""));
  }
  append(SHEET_NAMES.vendors, { 廠商ID: "V-1", 廠商名稱: "虛構企業", Email: "fixture@example.invalid" });
  append(SHEET_NAMES.events, { 活動ID: "E-1", 活動名稱: "虛構活動" });
  append(SHEET_NAMES.records, { 往來ID: "R-1", 廠商ID: "V-1", 活動ID: "E-1", 聯絡狀態: "未聯絡" });
  let connections = 0, reads = 0, sessions = 0;
  const deps: WorkspaceCatalogDeps = {
    async getCurrentUser(headers) { sessions++; assert.equal(headers.get("Cookie"), "fixture-session"); return user; },
    async getConnection() {
      connections++;
      return { status: "ready", clubId: "fixture-club", client: { async readValues(range) { reads++; return structuredClone(tables.get(range)!); } } };
    },
  };
  return { deps, tables, append, setUser: (value: CurrentUser | null) => { user = value; }, counts: () => ({ reads, connections, sessions }) };
}
const headers = () => new Headers({ Cookie: "fixture-session" });

describe("正式工作台資料讀取（注入既有 Session／SheetsConnection，完全離線）", () => {
  it("未登入不能建立 Sheets 連線或讀取資料", async () => {
    const h = harness(); h.setUser(null);
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "not_signed_in" });
    assert.equal(h.counts().reads, 0); assert.equal(h.counts().connections, 0);
  });
  it("未加入社團不能讀取資料", async () => {
    const h = harness(); h.setUser({ id: "fixture-user-none", email: "fixture@example.invalid", name: "fixture", role: null, clubId: null });
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "no_club" });
    assert.equal(h.counts().connections, 0);
  });
  it("D-007 已授權組員可經網頁讀取①②③，不依顯示姓名猜測角色", async () => {
    const h = harness(); h.setUser({ id: "fixture-user-member", email: "member@example.invalid", name: "測試公關長", role: "member", clubId: "fixture-club" });
    const result = await loadWorkspaceCatalog(headers(), h.deps);
    assert.equal(result.status, "ready");
    assert.equal(h.counts().reads, 3); assert.equal(h.counts().connections, 1);
  });
  it("公關長只讀三張完整表，跳過標題／說明，保留 ID 與原始列號且不提供寫入能力", async () => {
    const h = harness(); const result = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(result.status === "ready");
    assert.equal(result.catalog.vendors.rows[0].id, "V-1");
    assert.equal(result.catalog.records.rows[0].values["聯絡狀態"], "未聯絡");
    assert.equal(result.catalog.vendors.rows[0].sheetRow, 3);
    assert.deepEqual(Object.keys(result.catalog), ["vendors", "activities", "records"]);
    assert.deepEqual(h.counts(), { reads: 3, connections: 1, sessions: 2 });
    assert.equal("appendRows" in result, false); assert.equal("spreadsheetId" in result, false);
  });
  it("讀取前與讀取後重查 Session，降權／跨社團時丟棄資料", async () => {
    for (const change of ["role", "club"] as const) {
      const h = harness(); const first = h.deps.getCurrentUser; let count = 0;
      h.deps.getCurrentUser = async headers => {
        const user = await first(headers); count++;
        return count === 1 ? user : { ...user!, ...(change === "role" ? { role: "member" as const } : { clubId: "other-club" }) };
      };
      assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "forbidden" });
    }
  });
  it("讀取期間 Better Auth user ID 改變，即使 Email 與社團相同也丟棄快照", async () => {
    const h = harness(); const original = h.deps.getCurrentUser; let calls = 0;
    h.deps.getCurrentUser = async headers => {
      const user = await original(headers);
      return ++calls === 1 ? user : { ...user!, id: "different-auth-user" };
    };
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "forbidden" });
    assert.equal(calls, 2);
  });
  for (const status of ["needs_setup", "authorization_required", "database_error", "not_configured"] as const) {
    it(`${status} 不轉成空資料或零筆成功`, async () => {
      const h = harness(); h.deps.getConnection = async () => ({ status });
      assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status });
    });
  }
  for (const damage of ["headers", "extra_header", "duplicate", "missing_id", "extra_column", "foreign_relation", "duplicate_pair", "missing_notes", "bad_cell"] as const) {
    it(`資料 ${damage} 時拒絕錯誤快照`, async () => {
      const h = harness(); const vendors = h.tables.get(`'${SHEET_NAMES.vendors}'`)!;
      if (damage === "headers") vendors[0].reverse();
      if (damage === "extra_header") vendors[0].push("extra");
      if (damage === "duplicate") vendors.push([...vendors[2]]);
      if (damage === "missing_id") vendors[2][0] = "";
      if (damage === "extra_column") vendors[2].push("extra");
      if (damage === "foreign_relation") h.tables.get(`'${SHEET_NAMES.records}'`)![2][1] = "other-vendor";
      if (damage === "duplicate_pair") h.append(SHEET_NAMES.records, { 往來ID: "R-2", 廠商ID: "V-1", 活動ID: "E-1" });
      if (damage === "missing_notes") vendors.splice(1);
      if (damage === "bad_cell") vendors[2][2] = Number.NaN;
      assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "data_invalid" });
    });
  }
  it("讀取錯誤回固定代碼，不包含 Token／SQL／原始資料", async () => {
    const h = harness(); h.deps.getConnection = async () => { throw new Error("fixture private SQL and token"); };
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "unavailable" });
  });
  it("真正空表才顯示零筆；搜尋及活動篩選使用正式資料值", async () => {
    const h = harness(); const result = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(result.status === "ready");
    assert.equal(selectCatalogRows(result.catalog, "vendors", { query: "虛構", activity: "E-1", page: 1 }).total, 1);
    assert.equal(selectCatalogRows(result.catalog, "vendors", { query: "missing", activity: "", page: 1 }).total, 0);
    assert.equal(selectCatalogRows(result.catalog, "records", { query: "虛構企業", activity: "E-1", page: 1 }).total, 1);
    assert.equal(selectCatalogRows(result.catalog, "records", { query: "", activity: "foreign-event", page: 1 }).total, 0);
    for (const table of h.tables.values()) table.splice(2);
    const empty = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(empty.status === "ready");
    assert.equal(empty.catalog.vendors.rows.length, 0);
  });
  it("分頁上限為 25，無效頁碼不會取得其他來源或執行查詢字串", async () => {
    const h = harness(); for (let i = 2; i <= 60; i++) h.append(SHEET_NAMES.vendors, { 廠商ID: `V-${i}`, 廠商名稱: `fixture ${i}` });
    const result = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(result.status === "ready");
    assert.equal(selectCatalogRows(result.catalog, "vendors", { query: "", activity: "", page: 1 }).rows.length, 25);
    const last = selectCatalogRows(result.catalog, "vendors", { query: "", activity: "", page: 99 });
    assert.equal(last.page, 3); assert.equal(last.rows.length, 10);
    assert.equal(selectCatalogRows(result.catalog, "vendors", { query: "", activity: "", page: NaN }).page, 1);
  });

  it("空列不壓縮實際列號，尾端省略的空格補空字串", async () => {
    const h = harness(), table = h.tables.get(`'${SHEET_NAMES.vendors}'`)!;
    table.splice(2, 0, [], ["", ""]);
    table.push([], ["V-2", "短列"]);
    const result = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(result.status === "ready");
    assert.deepEqual(result.catalog.vendors.rows.map(r => [r.id, r.sheetRow]), [["V-1", 5], ["V-2", 7]]);
    assert.equal(result.catalog.vendors.rows[1].values.Email, "");
    assert.equal(table[6].length, 2, "不修改來源陣列");
  });
  it("③關聯顯示和搜尋依真實 ID 查①②，不誤用過時名稱", async () => {
    const h = harness(); const records = h.tables.get(`'${SHEET_NAMES.records}'`)!;
    records[2][2] = "過時廠商名稱"; records[2][4] = "過時活動名稱";
    const result = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(result.status === "ready");
    assert.equal(catalogDisplayValue(result.catalog, "records", result.catalog.records.rows[0], "廠商名稱"), "虛構企業");
    assert.equal(catalogDisplayValue(result.catalog, "records", result.catalog.records.rows[0], "活動名稱"), "虛構活動");
    assert.equal(result.catalog.records.rows[0].values["廠商名稱"], "過時廠商名稱", "仍保留來源儲存格");
  });
  it("停止聯絡可辨識中文與布林值，空白不當成可聯絡", async () => {
    const h = harness(), table = h.tables.get(`'${SHEET_NAMES.vendors}'`)!;
    const index = table[0].indexOf("廠商主動要求停止聯絡");
    for (const [raw, expected] of [["是", "停止聯絡"], [true, "停止聯絡"], ["否", "未標記停止"], [false, "未標記停止"], ["", "停止聯絡狀態待確認"]] as const) {
      table[2][index] = raw;
      const result = await loadWorkspaceCatalog(headers(), h.deps); assert.ok(result.status === "ready");
      assert.equal(contactStopLabel(result.catalog.vendors.rows[0]), expected);
    }
  });
  it("連線內的可信社團與 Session 不同時，讀取前就阻擋", async () => {
    const h = harness(), original = h.deps.getConnection;
    h.deps.getConnection = async headers => ({ ...await original(headers), status: "ready", clubId: "other-club", client: { async readValues() { assert.fail("不可讀取其他社團"); } } });
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "forbidden" });
  });
  it("未知角色不能取得連線，讀取中登出或換人也不回傳快照", async () => {
    const h = harness(); h.setUser({ id: "fixture-user-none", email: "fixture@example.invalid", name: "fixture", role: "owner", clubId: "fixture-club" } as unknown as CurrentUser);
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "forbidden" });
    assert.equal(h.counts().connections, 0);
    for (const next of [null, { id: "fixture-user-other", email: "other@example.invalid", name: "fixture", role: "pr_lead", clubId: "fixture-club" }] as const) {
      const h = harness(), original = h.deps.getCurrentUser; let count = 0;
      h.deps.getCurrentUser = async headers => ++count === 1 ? original(headers) : next;
      assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "forbidden" });
    }
  });
  it("實際讀取發生授權失效時保留安全狀態，不混成空表", async () => {
    const h = harness(); h.deps.getConnection = async () => ({ status: "ready", clubId: "fixture-club", client: { async readValues() { throw new SheetsConnectionError("authorization_required"); } } });
    assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: "authorization_required" });
  });
});

describe("Session → 綁定 → Token Provider → 正式 Sheets Transport → ①②③（Mock HTTP）", () => {
  for (const role of ["member", "pr_lead"] as const) {
    it(`${role} 的兩社團並行讀取各自綁定；偽造來源 Header 無效，全程只送 GET`, async () => {
      const fixture = harness(); const observed: string[] = [];
      const getCurrentUser = async (headers: Headers): Promise<CurrentUser> => ({ id: "fixture-user", email: "fixture@example.invalid", name: "fixture", clubId: headers.get("Cookie") === "session-b" ? "club-b" : "club-a", role });
      const deps: SheetsConnectionDeps = {
        getCurrentUser,
        async readBinding(clubId) { return { clubId, spreadsheetId: `sheet-${clubId}` }; },
        getTokenProvider: () => ({ async getAccessToken(clubId) { return `offline-${clubId}`; }, forget() { assert.fail("不撤銷或更動授權"); } }),
        createClient: connection => createSheetsTransport(connection, async (input, init) => {
          assert.equal(init?.method, "GET"); assert.equal(init.body, undefined);
          const url = new URL(String(input)), id = url.pathname.split("/")[3];
          assert.equal(new Headers(init.headers).get("Authorization"), `Bearer offline-${id.slice("sheet-".length)}`);
          const range = decodeURIComponent(url.pathname.split("/values/")[1]);
          assert.ok([`'${SHEET_NAMES.vendors}'`, `'${SHEET_NAMES.events}'`, `'${SHEET_NAMES.records}'`].includes(range));
          observed.push(id);
          return Response.json({ range, values: fixture.tables.get(range) });
        }),
      };
      const results = await Promise.all(["session-a", "session-b"].map(cookie => loadWorkspaceCatalog(new Headers({ Cookie: cookie, "x-club-id": "foreign", "x-spreadsheet-id": "foreign", "x-access-token": "offline-forged" }), {
        getCurrentUser, getConnection: headers => resolveSheetsConnection(headers, deps),
      })));
      assert.ok(results.every(r => r.status === "ready"));
      assert.equal(observed.filter(id => id === "sheet-club-a").length, 3);
      assert.equal(observed.filter(id => id === "sheet-club-b").length, 3);
    });
  }
  for (const httpStatus of [401, 403, 404, 500]) {
    it(`Google ${httpStatus} 不洩漏回應、不重試、不當成空資料庫`, async () => {
      const h = harness(); let calls = 0;
      const connectionDeps: SheetsConnectionDeps = {
        getCurrentUser: h.deps.getCurrentUser,
        async readBinding() { return { clubId: "fixture-club", spreadsheetId: "offline-sheet" }; },
        getTokenProvider: () => ({ async getAccessToken() { return "offline-placeholder"; }, forget() {} }),
        createClient: connection => createSheetsTransport(connection, async (_url, init) => {
          calls++; assert.equal(init?.method, "GET");
          return Response.json({ error: { message: "fixture private Google response" } }, { status: httpStatus });
        }),
      };
      h.deps.getConnection = headers => resolveSheetsConnection(headers, connectionDeps);
      assert.deepEqual(await loadWorkspaceCatalog(headers(), h.deps), { status: httpStatus === 401 || httpStatus === 403 ? "authorization_required" : "read_failed" });
      assert.equal(calls, 3, "①②③各一次，沒有自動重試");
    });
  }
});
