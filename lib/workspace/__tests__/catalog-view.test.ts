import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as core from "../catalog-core.ts";
import { VENDOR_COLUMNS, EVENT_COLUMNS, RECORD_COLUMNS } from "../../sheets/schema.ts";

// Node 的 TypeScript runner 不處理 JSX；只轉譯實際的純顯示元件，沒有啟動產品測試模式。
const require = createRequire(import.meta.url);
const output = ts.transpileModule(readFileSync(fileURLToPath(new URL("../../../app/(app)/workspace/catalog-view.tsx", import.meta.url)), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compiledView = { exports: {} as { default?: React.ComponentType<Record<string, unknown>> } };
new Function("require", "module", "exports", output)((name: string) => {
  if (name === "next/link") return { __esModule: true, default: ({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) => {
    void _prefetch;
    return createElement("a", props, children as React.ReactNode);
  } };
  if (name === "../../../lib/workspace/catalog-core") return core;
  return require(name);
}, compiledView, compiledView.exports);
const View = compiledView.exports.default!;

function row(id: string, values: Record<string, string>): core.CatalogRow { return { id, sheetRow: 5, values }; }
function fixture(): core.WorkspaceCatalog {
  return {
    vendors: { columns: VENDOR_COLUMNS, rows: [row("V<&1", { 廠商ID: "V<&1", 廠商名稱: '離線測試 <script>alert("x")</script> & 公司', 主要聯絡方式: "LINE", 主要聯絡資訊: "fixture_line", Email: "fixture@example.invalid", 廠商主動要求停止聯絡: "是" })] },
    activities: { columns: EVENT_COLUMNS, rows: [row("E-1", { 活動ID: "E-1", 活動名稱: "測試活動", 活動狀態: "招商中", 合作需求: "測試需求" })] },
    records: { columns: RECORD_COLUMNS, rows: [row("R-1", { 往來ID: "R-1", 廠商ID: "V<&1", 活動ID: "E-1", 負責組員: "測試組員", 聯絡狀態: "洽談中", 處理決策: "繼續追蹤" })] },
  };
}
function render(kind: core.CatalogKind, catalog = fixture(), query = "", selected?: core.CatalogRow) {
  return renderToStaticMarkup(createElement(View, { catalog, kind, query, activity: "", page: 1, selected }));
}

describe("實際工作區顯示元件（離線 SSR，不偽造正式 Session）", () => {
  it("中文、特殊字元、儲存格腳本與查詢文字均轉義；不產生可執行 HTML 或寫入表單", () => {
    const html = render("vendors");
    assert.ok(html.includes("離線測試 &lt;script&gt;"));
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("fixture_line") && html.includes("fixture@example.invalid") && html.includes("停止聯絡"));
    assert.match(html, /method="get"/); assert.doesNotMatch(html, /method="post"|javascript:/i);
    const query = render("vendors", fixture(), '"><img src=x onerror=alert(1)>');
    assert.ok(query.includes("&lt;img")); assert.ok(!query.includes("<img"));
  });
  it("③以關聯 ID 顯示①②名稱、組員及合作進度，連結正確編碼", () => {
    const catalog = fixture(), html = render("records", catalog, "", catalog.records.rows[0]);
    assert.ok(html.includes("測試活動") && html.includes("測試組員") && html.includes("洽談中"));
    assert.ok(html.includes("/workspace/vendors?id=V%3C%261"));
    assert.ok(html.includes("資料列 5"));
    assert.ok(!html.includes("spreadsheetId") && !html.includes("accessToken"));
  });
  it("空表與篩選無結果清楚區分，沒有虛構數字或廠商", () => {
    const catalog = fixture();
    const empty = render("vendors", { ...catalog, vendors: { columns: VENDOR_COLUMNS, rows: [] } });
    assert.ok(empty.includes("目前尚無資料。") && empty.includes("符合篩選 0 筆"));
    const filtered = render("vendors", catalog, "no-such-company");
    assert.ok(filtered.includes("沒有符合篩選條件的資料。"));
  });
  it("桌面表格、手機卡片、標籤與搜尋入口皆存在，不依賴手機橫向長表", () => {
    const html = render("activities");
    assert.ok(html.includes("md:block") && html.includes("md:hidden"));
    assert.ok(html.includes("招商中") && html.includes("測試需求"));
    assert.ok(html.includes('name="q"') && html.includes('name="activity"'));
    assert.ok(html.includes("活動行動版清單") && html.includes('scope="col"'));
  });
});
