// M3：欄位對應只剩「廠商名稱・聯絡方式・備註」三列。純函式，不呼叫 AI、不連試算表。
// fixture 用 Liana 檔案的欄位名稱，樣本值全部是虛構的（示範咖啡、範例文具…），不放真實廠商或人名。
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { prepareSource } from "../classify.ts";
import { proposeColumns, rawKeys, type ColumnSuggestion } from "../column-map.ts";
import {
  archivedColumns,
  autoPicked,
  checkSimpleMap,
  setColumn,
  simpleMapFromProposals,
  targetsFromSimpleMap,
} from "../simple-map.ts";
import { planImport } from "../vendor-plan.ts";
import { washVendorRow } from "../vendor-row.ts";

const HEADERS = [
  "ft待確認",
  "第一次寄信",
  "第一次寄信 10/21",
  "第二次寄信10/28",
  "第三次寄信10/28",
  "廠商名稱",
  "聯絡方式",
  "回信時間待確認",
  "狀態",
  "贊助內容",
  "備註",
];
const ROWS = [
  ["是", "已寄", "V", "V", "", "示範咖啡", "hello@demo-coffee.example", "10/30", "已回覆", "飲料折價券", "去年有合作，窗口很好聊"],
  ["否", "已寄", "V", "", "", "範例文具", "02-2345-6789", "", "未回覆", "文具禮盒", ""],
  ["", "未寄", "", "", "", "示範書店", "LINE：demo-bookstore／0912-345-678", "11/2", "婉拒", "", "今年預算已用完"],
];
const NAME = HEADERS.indexOf("廠商名稱");
const CONTACT = HEADERS.indexOf("聯絡方式");
const NOTES = HEADERS.indexOf("備註");
const batch = { batchId: "IMP-20261216-120000", createdAt: "2026-12-16T04:00:00.000Z", createdBy: "pr-lead@example.com" };

describe("欄位對應：三列（廠商名稱・聯絡方式・備註）", () => {
  it("AI 沒回應（只看欄位名稱猜）：廠商名稱、聯絡方式、備註各自對到同名的欄，其他 8 欄自動封存", () => {
    const proposals = proposeColumns(HEADERS, ROWS, null);
    const map = simpleMapFromProposals(proposals);
    assert.deepEqual(map, { name: NAME, contact: [CONTACT], notes: [NOTES] });
    const archived = archivedColumns(proposals, map);
    assert.equal(archived.length, 8);
    assert.deepEqual(archived.map((i) => HEADERS[i]), HEADERS.filter((_, i) => ![NAME, CONTACT, NOTES].includes(i)));
    assert.deepEqual(checkSimpleMap(proposals, map).errors, []);
  });

  it("AI 有回應、把狀態和日期判斷成舊狀態／舊日期：一樣只留三列，狀態和日期不寫進廠商名單", () => {
    const suggestions: ColumnSuggestion[] = [
      { column: 1, target: "舊狀態", confident: true },
      { column: 2, target: "舊日期", confident: true },
      { column: 5, target: "廠商名稱", confident: true },
      { column: 6, target: "混合聯絡", confident: true },
      { column: 7, target: "舊日期", confident: false },
      { column: 8, target: "舊狀態", confident: true },
      { column: 9, target: "封存", confident: true },
      { column: 10, target: "備註", confident: true },
    ];
    const proposals = proposeColumns(HEADERS, ROWS, suggestions);
    const map = simpleMapFromProposals(proposals);
    assert.deepEqual(map, { name: NAME, contact: [CONTACT], notes: [NOTES] });
    const targets = targetsFromSimpleMap(proposals, map);
    assert.equal(targets[NAME], "廠商名稱");
    assert.equal(targets[CONTACT], "混合聯絡"); // 聯絡方式沿用 column-map 的判斷，使用者不用分
    assert.equal(targets[NOTES], "備註");
    assert.equal(targets.filter((t) => t === "封存").length, 8);
  });

  it("一欄只能放在一列；換廠商名稱時舊的那欄回到封存", () => {
    const proposals = proposeColumns(HEADERS, ROWS, null);
    let map = simpleMapFromProposals(proposals);
    map = setColumn(map, "notes", 9, true); // 贊助內容也放進備註
    assert.deepEqual(map.notes, [9, NOTES]);
    map = setColumn(map, "contact", NOTES, true); // 把備註欄移到聯絡方式
    assert.deepEqual(map.notes, [9]);
    assert.deepEqual(map.contact, [CONTACT, NOTES]);
    map = setColumn(map, "name", 0, true);
    assert.equal(map.name, 0);
    assert.ok(archivedColumns(proposals, map).includes(NAME));
  });

  it("沒選廠商名稱不能開始；看起來是聯絡資料的欄被拿掉時要提醒放回聯絡方式", () => {
    const proposals = proposeColumns(HEADERS, ROWS, null);
    const initial = simpleMapFromProposals(proposals);
    const noName = setColumn(initial, "name", NAME, false);
    assert.ok(checkSimpleMap(proposals, noName).errors.includes("請選一欄當「廠商名稱」"));
    const noContact = setColumn(initial, "contact", CONTACT, false);
    assert.match(checkSimpleMap(proposals, noContact).errors.join(""), /「聯絡方式」看起來是聯絡資料，請放進「聯絡方式」/u);
  });

  it("「已自動選好」只在使用者沒改過時顯示", () => {
    const proposals = proposeColumns(HEADERS, ROWS, null);
    const initial = simpleMapFromProposals(proposals);
    assert.equal(autoPicked(initial, initial, "name"), true);
    assert.equal(autoPicked(initial, initial, "notes"), true);
    assert.equal(autoPicked(initial, setColumn(initial, "notes", 9, true), "notes"), false);
  });
});

describe("備註：舊表備註欄寫進廠商名單的【舊資料】", () => {
  function wash(targetsFor: (proposals: ReturnType<typeof proposeColumns>) => ReturnType<typeof targetsFromSimpleMap>) {
    const keys = rawKeys(HEADERS);
    const proposals = proposeColumns(HEADERS, ROWS, null);
    const targets = targetsFor(proposals);
    const map = Object.fromEntries(keys.map((key, i) => [key, targets[i]]));
    const prepared = prepareSource("歷屆廠商.xlsx｜工作表1", keys, ROWS);
    const candidates = prepared.rows.map((row) => washVendorRow(row, map, null));
    return planImport({ candidates, failed: [], existing: [], exactDuplicates: 0, batch }).plan.vendorsCreate;
  }

  it("備註欄有值：廠商名單的備註出現【舊資料】內容；沒值的不寫", () => {
    const vendors = wash((proposals) => targetsFromSimpleMap(proposals, simpleMapFromProposals(proposals)));
    const coffee = vendors.find((v) => v.廠商名稱 === "示範咖啡")!;
    assert.equal(coffee.備註, "【舊資料】備註：去年有合作，窗口很好聊");
    const stationery = vendors.find((v) => v.廠商名稱 === "範例文具")!;
    assert.equal(stationery.備註, "");
    // 封存的欄（狀態、贊助內容…）不寫進廠商名單
    assert.doesNotMatch(String(coffee.備註), /已回覆|飲料折價券/u);
  });

  it("備註選了好幾欄：合併成一行，每欄標欄名", () => {
    const vendors = wash((proposals) => targetsFromSimpleMap(proposals, setColumn(simpleMapFromProposals(proposals), "notes", 9, true)));
    const coffee = vendors.find((v) => v.廠商名稱 === "示範咖啡")!;
    assert.equal(coffee.備註, "【舊資料】贊助內容：飲料折價券；備註：去年有合作，窗口很好聊");
    const stationery = vendors.find((v) => v.廠商名稱 === "範例文具")!;
    assert.equal(stationery.備註, "【舊資料】贊助內容：文具禮盒");
  });
});
