import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as copy from "../vendor-letter-copy.ts";
import * as letters from "../vendor-letter.ts";
import * as catalogCore from "../../workspace/catalog-core.ts";
import { VENDOR_COLUMNS, EVENT_COLUMNS, RECORD_COLUMNS } from "../../sheets/schema.ts";

const require = createRequire(import.meta.url);
const link = { __esModule: true, default: ({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) => {
  void _prefetch; return createElement("a", props, children as ReactNode);
} };
function component(path: string, modules: Record<string, unknown>) {
  const compiled = { exports: {} as { default: (props: Record<string, unknown>) => ReactElement } };
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", source)((name: string) => {
    if (name === "next/link") return link;
    if (name in modules) return modules[name];
    assert.ok(name.startsWith("react"), `不得意外載入伺服器或外部依賴：${name}`);
    return require(name);
  }, compiled, compiled.exports);
  return compiled.exports;
}
const Editor = component("../../../app/workspace/compose/letter-editor.tsx", { "../../../lib/drafts/vendor-letter-copy": copy });
const Notice = component("../../../app/workspace/catalog-notice.tsx", {});
function source(): Extract<catalogCore.CatalogResult, { status: "ready" }> {
  return { status: "ready", user: { name: "Fixture", email: "member@example.invalid", clubId: "fixture-club", role: "member" },
    catalog: {
      vendors: { columns: VENDOR_COLUMNS, rows: [{ id: "V<&1", sheetRow: 3, values: { 廠商名稱: "中文 <script>測試</script> & 公司", 聯絡窗口: "測試窗口", Email: "contact@example.invalid", 廠商主動要求停止聯絡: "否" } }] },
      activities: { columns: EVENT_COLUMNS, rows: [{ id: "E-1", sheetRow: 3, values: { 活動名稱: "成果展", 活動日期: "2026-12-18" } }] },
      records: { columns: RECORD_COLUMNS, rows: [] },
    } };
}
async function renderPage(result: catalogCore.CatalogResult, search: Record<string, string | string[]> = { vendor: "V<&1", activity: "E-1" }) {
  let reads = 0;
  const Page = component("../../../app/workspace/compose/page.tsx", {
    "next/headers": { headers: async () => new Headers({ Cookie: "offline-session" }) },
    "next/navigation": { redirect: (path: string) => { throw new Error(`redirect:${path}`); } },
    "@/lib/workspace/catalog": { getWorkspaceCatalog: async (headers: Headers) => {
      reads++; assert.equal(headers.get("Cookie"), "offline-session"); return result;
    } },
    "@/lib/drafts/vendor-letter": letters,
    "../catalog-notice": Notice,
    "./letter-editor": Editor,
  }).default;
  const wrapper = Page({ searchParams: Promise.resolve(search) }) as ReactElement<{ children: ReactElement }>;
  const child = wrapper.props.children;
  const content = await (child.type as (props: object) => Promise<ReactNode>)(child.props as object);
  return { html: renderToStaticMarkup(createElement("div", null, content)), reads };
}

describe("實際招商信網頁元件與工作區入口（離線）", () => {
  it("由正式 catalog 入口載入，中文及腳本作為文字顯示，無機密／寄送表單", async () => {
    const { html, reads } = await renderPage(source());
    assert.equal(reads, 1);
    assert.ok(html.includes("&lt;script&gt;測試&lt;/script&gt;"));
    assert.ok(!html.includes("<script>"));
    for (const text of ["沒有代為寄送", "沒有自動保存草稿", "手動登錄", "複製不代表核准", "活動（選填）", "複製正文"]) assert.ok(html.includes(text), text);
    assert.match(html, /method="get"/);
    assert.doesNotMatch(html, /method="post"|mailto:|Gmail Message ID|spreadsheetId|accessToken/);
    assert.match(html, /disabled="">複製收件人/);
    assert.match(html, /disabled="">複製全部內容/);
    assert.match(html, /disabled="">複製正文/);
    assert.ok(html.includes("正文仍保留公版提示"));
    assert.ok(html.includes('aria-describedby="signature-hint"'));
    assert.ok(!html.includes("已複製正文。"));
  });
  it("未登入導向登入；讀取失敗不顯示編輯器、假資料或成功", async () => {
    await assert.rejects(renderPage({ status: "not_signed_in" }), /redirect:\/login/);
    for (const status of ["no_club", "forbidden", "needs_setup", "authorization_required", "read_failed", "data_invalid"] as const) {
      const { html } = await renderPage({ status });
      assert.ok(html.includes("目前無法顯示社團資料"));
      assert.ok(!html.includes("複製正文"));
      assert.ok(!html.includes("中文 &lt;script&gt;"));
    }
  });
  it("空資料／跨社團 ID／額外資料來源參數不產生編輯器", async () => {
    const original = source();
    const empty = { ...original, catalog: { ...original.catalog, vendors: { columns: VENDOR_COLUMNS, rows: [] } } };
    assert.ok((await renderPage(empty, {})).html.includes("社團資料庫目前沒有廠商"));
    assert.ok(!(await renderPage(source(), { vendor: "other-club-vendor" })).html.includes("複製正文"));
    const searches: Record<string, string | string[]>[] = [{ vendor: "V<&1", clubId: "attacker" }, { vendor: ["V<&1", "other"] }];
    for (const search of searches) {
      const result = await renderPage(source(), search);
      assert.ok(result.html.includes("查詢條件不正確")); assert.equal(result.reads, 0);
    }
  });
  it("廠商桌面、手機及詳情皆有正確編碼的建立入口；其他工作區不冒出寄信操作", () => {
    const View = component("../../../app/workspace/catalog-view.tsx", { "../../lib/workspace/catalog-core": catalogCore }).default;
    const catalog = source().catalog;
    const html = renderToStaticMarkup(createElement(View, { catalog, kind: "vendors", query: "", activity: "", page: 1, selected: catalog.vendors.rows[0] }));
    assert.equal((html.match(/href="\/workspace\/compose\?vendor=V%3C%261"/g) ?? []).length, 3);
    const other = renderToStaticMarkup(createElement(View, { catalog, kind: "activities", query: "", activity: "", page: 1 }));
    assert.ok(!other.includes("建立招商信"));
  });
});
