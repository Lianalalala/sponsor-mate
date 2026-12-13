import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { guessMapping, planVendorImport, splitContact, validateMapping } from "./plan.ts";

const batch = { batchId: "IMP-20261211-120000", createdAt: "2026-12-11T04:00:00.000Z", createdBy: "lead@x.com" };
const headers = ["公司名稱", "聯絡人", "E-mail", "電話", "LINE／IG", "備註"];

describe("guessMapping：依欄位名稱猜對應", () => {
  it("常見寫法都猜得到，猜不到的是 null", () => {
    const m = guessMapping(headers);
    assert.equal(m.廠商名稱, 0);
    assert.equal(m.聯絡窗口, 1);
    assert.equal(m.Email, 2);
    assert.equal(m.電話, 3);
    assert.equal(m.其他聯絡管道, 4);
    assert.equal(m.備註, 5);
    assert.equal(m.產業類別, null);
  });
});

describe("validateMapping", () => {
  it("廠商名稱必填", () => assert.equal(validateMapping({ 廠商名稱: null }, 3), null));
  it("同一欄不能對到兩個欄位", () => assert.equal(validateMapping({ 廠商名稱: 0, Email: 0 }, 3), null));
  it("超出欄數擋下", () => assert.equal(validateMapping({ 廠商名稱: 5 }, 3), null));
});

describe("planVendorImport", () => {
  const mapping = guessMapping(headers);
  const table = {
    headers,
    rows: [
      ["全家便利商店", "王小明", "fm@family.com", "02-1234", "", "112 合作過"],
      ["全家 便利商店", "", "pr@family.com", "", "IG: familymart", ""],
      ["", "沒名字", "x@y.com", "", "", ""],
      ["小農市集", "", "", "", "官網表單", ""],
      ["既有咖啡", "", "a@b.com", "", "", ""],
      ["", "", "", "", "", ""],
    ],
  };
  const result = planVendorImport(table, mapping, [{ id: "V-0003", name: "既有咖啡" }], batch);

  it("統計：合併、沒名字、已存在", () =>
    assert.deepEqual(result.stats, { totalRows: 5, created: 2, mergedRows: 1, skippedNoName: 1, skippedExisting: 1 }));
  it("同名合併：取第一個有值的欄位，多的 Email 放其他聯絡管道", () => {
    const fm = result.create[0];
    assert.equal(fm.廠商ID, "V-0004");
    assert.equal(fm.廠商名稱, "全家便利商店");
    assert.equal(fm.Email, "fm@family.com");
    assert.equal(fm.主要聯絡方式, "Email");
    assert.equal(fm.主要聯絡資訊, "");
    assert.equal(fm.其他聯絡管道, "pr@family.com；IG: familymart");
    assert.equal(fm.聯絡窗口, "王小明");
    assert.equal(fm.資料來源, "Excel 匯入｜IMP-20261211-120000");
  });
  it("沒有 Email、沒有電話 → 主要聯絡方式是其他", () => {
    const farm = result.create[1];
    assert.equal(farm.主要聯絡方式, "其他");
    assert.equal(farm.主要聯絡資訊, "官網表單");
    assert.equal(farm.廠商主動要求停止聯絡, "否");
  });
});

describe("splitContact：一格混合的聯絡資料自動拆開", () => {
  it("Email、手機、LINE 拆成三種", () =>
    assert.deepEqual(splitContact("Email: pr@abc.com / 0912-345-678 / LINE: abc123"), {
      emails: ["pr@abc.com"],
      phones: ["0912-345-678"],
      other: "LINE: abc123",
    }));
  it("只有 Email", () => assert.deepEqual(splitContact("lianapeng2021@gmail.com"), { emails: ["lianapeng2021@gmail.com"], phones: [], other: "" }));
  it("市話", () => assert.deepEqual(splitContact("(02)2345-6789").phones, ["(02)2345-6789"]));
  it("只有官網", () => assert.deepEqual(splitContact("官網表單 https://abc.com/form"), { emails: [], phones: [], other: "官網表單 https://abc.com/form" }));
});

describe("guessMapping：名稱猜不到時看內容", () => {
  it("欄名叫「聯絡方式」→ 混合欄位", () => assert.equal(guessMapping(["廠商名稱", "聯絡方式", "備註"]).聯絡方式, 1));
  it("欄名沒提示，但內容大多是 Email → 聯絡方式", () =>
    assert.equal(guessMapping(["店名", "資料"], [["A", "a@x.com"], ["B", "b@y.com"], ["C", ""]]).聯絡方式, 1));
});

describe("planVendorImport：混合聯絡方式欄", () => {
  const h = ["廠商名稱", "聯絡方式", "備註"];
  const r = planVendorImport({ headers: h, rows: [["甲公司", "a@x.com 0912345678 LINE:jia", ""], ["乙店", "02-2345-6789", ""]] }, guessMapping(h), [], batch);
  it("有 Email → 主要聯絡方式 Email，電話、LINE 也分別存好", () => {
    assert.equal(r.create[0].Email, "a@x.com");
    assert.equal(r.create[0].電話, "0912345678");
    assert.equal(r.create[0].其他聯絡管道, "LINE:jia");
    assert.equal(r.create[0].主要聯絡方式, "Email");
  });
  it("只有電話 → 主要聯絡方式電話", () => {
    assert.equal(r.create[1].主要聯絡方式, "電話");
    assert.equal(r.create[1].主要聯絡資訊, "02-2345-6789");
  });
});
