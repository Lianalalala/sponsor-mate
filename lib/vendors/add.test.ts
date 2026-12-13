// 新增廠商的檢查規則（純函式，不連 Sheets）
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkNewVendor } from "./check.ts";

const existing = [
  { id: "V-0001", name: "全家便利商店", email: "pr@family.example.com" },
  { id: "V-0039", name: "手目耳眼鏡SeeMore", email: null },
];
const meta = { now: "2026-12-12T10:00:00.000Z", by: "lead@example.com" };

describe("新增廠商", () => {
  it("通過：ID 接在最大編號後面，主要聯絡方式是 Email，資料來源標系統手動新增", () => {
    const r = checkNewVendor({ name: "測試廠商（Liana）", email: "me@example.com" }, existing, meta);
    assert.ok(r.ok);
    assert.equal(r.preview.id, "V-0040");
    assert.equal(r.row.主要聯絡方式, "Email");
    assert.equal(r.row.廠商主動要求停止聯絡, "否");
    assert.equal(r.row.資料來源, "系統手動新增");
  });
  it("同名（忽略大小寫、全半形、空白）→ 擋下", () => {
    const r = checkNewVendor({ name: " 手目耳眼鏡ＳＥＥＭＯＲＥ " }, existing, meta);
    assert.equal(r.ok, false);
  });
  it("同 Email → 擋下", () => {
    assert.equal(checkNewVendor({ name: "全家（新）", email: "PR@family.example.com" }, existing, meta).ok, false);
  });
  it("Email 格式不對、沒填名稱 → 擋下", () => {
    assert.equal(checkNewVendor({ name: "X", email: "not-an-email" }, existing, meta).ok, false);
    assert.equal(checkNewVendor({ name: "  " }, existing, meta).ok, false);
  });
  it("名稱互相包含 → 可以新增，但列出相似廠商提醒", () => {
    const r = checkNewVendor({ name: "全家" }, existing, meta);
    assert.ok(r.ok);
    assert.deepEqual(r.preview.similar.map((s) => s.id), ["V-0001"]);
  });
  it("只有電話 → 主要聯絡方式是電話", () => {
    const r = checkNewVendor({ name: "某某咖啡", phone: "02-1234-5678" }, existing, meta);
    assert.ok(r.ok);
    assert.equal(r.row.主要聯絡方式, "電話");
    assert.equal(r.row.主要聯絡資訊, "02-1234-5678");
  });
});

import { checkVendorUpdate } from "./check.ts";
import { VENDOR_COLUMNS } from "../washing/write-plan.ts";

const row = Object.fromEntries(VENDOR_COLUMNS.map((c) => [c, ""])) as Record<(typeof VENDOR_COLUMNS)[number], string>;
const current = { ...row, 廠商ID: "V-0001", 廠商名稱: "example", Email: "me@example.com", 主要聯絡方式: "Email", 廠商主動要求停止聯絡: "否" };
const others = [{ id: "V-0039", name: "手目耳眼鏡SeeMore", email: null }];

describe("修改廠商", () => {
  it("改名稱：只列出有變的欄位，並更新最後更新時間／人", () => {
    const r = checkVendorUpdate(current, { name: "測試廠商" }, others, meta);
    assert.ok(r.ok);
    assert.deepEqual(r.changes, [{ column: "廠商名稱", before: "example", after: "測試廠商" }]);
    assert.equal(r.cells.最後更新人, "lead@example.com");
  });
  it("改成別家廠商的名稱 → 擋下", () => {
    assert.equal(checkVendorUpdate(current, { name: "手目耳眼鏡seemore" }, others, meta).ok, false);
  });
  it("清空 Email、沒有電話 → 主要聯絡方式改成空白", () => {
    const r = checkVendorUpdate(current, { email: "" }, others, meta);
    assert.ok(r.ok);
    assert.equal(r.cells.主要聯絡方式, "");
  });
  it("沒有變動 → 不寫入", () => {
    assert.equal(checkVendorUpdate(current, { name: "example" }, others, meta).ok, false);
  });
  it("標記停止聯絡 → 寫「是」", () => {
    const r = checkVendorUpdate(current, { stopContact: true }, others, meta);
    assert.ok(r.ok);
    assert.equal(r.cells.廠商主動要求停止聯絡, "是");
  });
});
