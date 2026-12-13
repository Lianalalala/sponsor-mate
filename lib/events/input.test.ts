import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildEventRow, checkProposalFile, nextEventId, validateEventInput } from "./input.ts";

describe("validateEventInput：建立活動", () => {
  const base = { name: "115 迎新", date: "2026-12-20" };
  it("最少只要名稱和日期，狀態預設籌備中", () => {
    const r = validateEventInput(base);
    assert.ok(r.ok);
    assert.equal(r.ok && r.input.status, "籌備中");
    assert.deepEqual(r.ok && r.input.folderPath, []);
  });
  it("缺名稱、日期錯、截止日晚於活動日都擋下", () => {
    assert.equal(validateEventInput({ date: "2026-12-20" }).ok, false);
    assert.equal(validateEventInput({ ...base, date: "2026-02-30" }).ok, false);
    assert.equal(validateEventInput({ ...base, deadline: "2026-12-21" }).ok, false);
  });
  it("不能建「歷史」狀態", () => assert.equal(validateEventInput({ ...base, status: "歷史" }).ok, false));
  it("資料夾路徑用斜線分層", () => {
    const r = validateEventInput({ ...base, folderPath: "上學期 / 迎新" });
    assert.deepEqual(r.ok && r.input.folderPath, ["上學期", "迎新"]);
  });
  it("名稱有斜線擋下", () => assert.equal(validateEventInput({ ...base, name: "迎新/晚會" }).ok, false));
});

describe("nextEventId", () => {
  it("接在最大的後面", () => assert.equal(nextEventId(["E-0001", "E-0009", "X"]), "E-0010"));
  it("沒有就從 1 開始", () => assert.equal(nextEventId([]), "E-0001"));
});

describe("buildEventRow", () => {
  it("欄位都填好，資料來源是系統建立", () => {
    const r = validateEventInput({ name: "耶誕晚會", date: "2026-12-24", deadline: "2026-12-15", summary: "簡介", needs: "飲料" });
    assert.ok(r.ok);
    const row = buildEventRow("E-0002", r.ok ? r.input : (null as never), { version: "v1", link: "https://drive/x" }, { email: "a@b.c", at: "t" });
    assert.equal(row.招商截止日, "2026-12-15");
    assert.equal(row.企劃書版本, "v1");
    assert.equal(row.活動狀態, "籌備中");
    assert.equal(row.資料來源, "系統建立");
  });
});

describe("checkProposalFile", () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
  it("PDF 通過", () => assert.equal(checkProposalFile("企劃書.pdf", pdf), null));
  it("副檔名對但內容不是 PDF 擋下", () => assert.notEqual(checkProposalFile("x.pdf", new Uint8Array([1, 2, 3, 4])), null));
  it("不是 .pdf 擋下", () => assert.notEqual(checkProposalFile("x.docx", pdf), null));
});

import { nextProposalVersion } from "./input.ts";
describe("nextProposalVersion", () => {
  it("v1 → v2、v9 → v10", () => {
    assert.equal(nextProposalVersion("v1"), "v2");
    assert.equal(nextProposalVersion("V9"), "v10");
  });
  it("看不懂就從 v2 開始", () => assert.equal(nextProposalVersion(""), "v2"));
});
