// 匯入舊資料改版（D-041）：欄位對應、分類、備註格式、合併預設值、驗算。全部是純函式，不呼叫 AI、不連試算表。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { STAGING_COLUMNS } from "../../washing/staging.ts";
import { classifyRows, prepareSource, type ImportExistingVendor } from "../classify.ts";
import {
  allowedTargets,
  checkColumnMap,
  proposeColumns,
  rawKeys,
  verifyColumn,
  type ColumnTarget,
  type SourceMap,
} from "../column-map.ts";
import { appendNotes, legacyLine, legacyLines } from "../notes.ts";
import { candidateFromStaging, newStagingRow, readStagingRecord } from "../staging-row.ts";
import { combineSummaries, isBalanced, mergeAllInZone, planDuplicates, planImport, NEW_VENDOR } from "../vendor-plan.ts";
import { splitContact, washVendorRow, type VendorCandidate } from "../vendor-row.ts";

const golden = JSON.parse(readFileSync(new URL("../../washing/__tests__/golden.json", import.meta.url), "utf8")) as {
  raw: string[][];
};
const [goldenHeaders, ...goldenRows] = golden.raw;
// 舊序、公司／店家、聯絡資料、聯絡日期、最後狀況、贊助內容、活動簡稱、處理人、備註
const GOLDEN_TARGETS: ColumnTarget[] = ["封存", "廠商名稱", "混合聯絡", "舊日期", "舊狀態", "封存", "舊活動", "封存", "備註"];
const batch = { batchId: "IMP-20261213-120000", createdAt: "2026-12-13T04:00:00.000Z", createdBy: "pr-lead@example.com" };

function washAll(headers: string[], rows: string[][], targets: ColumnTarget[], source = "golden.xlsx") {
  const keys = rawKeys(headers);
  const prepared = prepareSource(source, keys, rows);
  const map = Object.fromEntries(keys.map((key, i) => [key, targets[i]]));
  return { prepared, candidates: prepared.rows.map((row) => washVendorRow(row, map, null)), keys };
}

const golden12 = () => washAll(goldenHeaders, goldenRows, GOLDEN_TARGETS);

function existingVendor(overrides: Partial<ImportExistingVendor> = {}): ImportExistingVendor {
  return {
    id: "V-0001", name: "青丘烘焙", email: null, contactMethod: null, contactInfo: "", contactPerson: null,
    otherChannels: null, stopContact: false, phone: "", title: "", industry: "", contactNote: "", notes: "",
    ...overrides,
  };
}

describe("欄位對應（第 2 步）", () => {
  it("Email 欄要程式驗證過大部分值是有效 Email 才算有把握", () => {
    assert.equal(verifyColumn("Email", ["a@b.com", "c@d.com", "e@f.tw", "g@h.com", ""]), true);
    assert.equal(verifyColumn("Email", ["a@b.com", "lifestyle.example.com", "沒有", "—"]), false);
  });

  it("值像聯絡資料的欄一律放 A 區，下拉選單不能選只留在封存區", () => {
    const headers = ["店名", "雜項"];
    const rows = [["全家", "0912-345-678"], ["萊爾富", "a@b.com"], ["OK", "line.me/abc"]];
    const proposal = proposeColumns(headers, rows, [
      { column: 0, target: "廠商名稱", confident: true },
      { column: 1, target: "封存", confident: true },
    ]);
    assert.equal(proposal[0].zone, "A"); // 廠商名稱一律要確認
    assert.equal(proposal[1].zone, "A");
    assert.equal(proposal[1].target, "混合聯絡");
    assert.equal(allowedTargets(proposal[1]).includes("封存"), false);
  });

  it("AI 有把握、程式也驗證過的欄放 B 區；活動、狀態、日期與用不到的欄不顯示", () => {
    const headers = ["店名", "產業", "活動", "序號"];
    const rows = [["全家", "便利商店", "迎新", "1"], ["萊爾富", "便利商店", "迎新", "2"]];
    const proposal = proposeColumns(headers, rows, [
      { column: 0, target: "廠商名稱", confident: true },
      { column: 1, target: "產業類別", confident: true },
      { column: 2, target: "舊活動", confident: true },
      { column: 3, target: null, confident: true },
    ]);
    assert.deepEqual(proposal.map((p) => p.zone), ["A", "B", "hidden", "hidden"]);
    assert.equal(proposal[3].target, "封存");
  });

  it("AI 沒有把握或沒回應時放 A 區；AI 沒回應就只看欄位名稱猜", () => {
    const rows = [["全家", "便利商店"]];
    const unsure = proposeColumns(["店名", "產業"], rows, [{ column: 1, target: "產業類別", confident: false }]);
    assert.equal(unsure[1].zone, "A");
    const fallback = proposeColumns(["廠商名稱", "產業類別"], rows, null);
    assert.deepEqual(fallback.map((p) => [p.target, p.zone]), [["廠商名稱", "A"], ["產業類別", "A"]]);
  });

  it("廠商名稱必須剛好一欄；沒有聯絡方式欄只警告、仍可繼續", () => {
    assert.deepEqual(checkColumnMap(["Email", "封存"]).errors, ["請選一欄當「廠商名稱」"]);
    assert.ok(checkColumnMap(["廠商名稱", "廠商名稱"]).errors.includes("「廠商名稱」只能對應一欄"));
    const noContact = checkColumnMap(["廠商名稱", "備註"]);
    assert.deepEqual(noContact.errors, []);
    assert.equal(noContact.warnings.length, 1);
    assert.ok(checkColumnMap(["廠商名稱", "封存"], [false, true]).errors.length > 0);
  });

  it("欄位名稱重複時加編號，原始資料不會互相蓋掉", () => {
    assert.deepEqual(rawKeys(["備註", "名稱", "備註", ""]), ["備註", "名稱", "備註 (2)", "第 4 欄"]);
  });
});

describe("清洗（第 3 步）", () => {
  it("混合欄用程式拆出 Email、電話，其他文字留在其他聯絡管道", () => {
    const parts = splitContact("窗口：王小明；Email：a@b.com；電話：0912-345-678；LINE：@abc");
    assert.deepEqual(parts.emails, ["a@b.com"]);
    assert.deepEqual(parts.phones, ["0912-345-678"]);
    assert.match(parts.other, /LINE：@abc/u);
  });

  it("Email 格式無效但有其他聯絡資訊：Email 留空，原文寫進聯絡備註，主要聯絡方式依其他資訊", () => {
    const { candidates } = washAll(["廠商", "Email", "電話"], [["晴街生活", "lifestyle.example.com", "02-2345-6789"]],
      ["廠商名稱", "Email", "電話"]);
    const [row] = candidates;
    assert.equal(row.email, null);
    assert.match(row.contactNote, /lifestyle\.example\.com/u);
    assert.equal(row.contactMethod, "電話");
    assert.equal(row.contactInfo, "02-2345-6789");
  });

  it("沒有任何聯絡資訊、判斷不出主要聯絡方式：照寫，主要聯絡方式留空", () => {
    const { candidates } = washAll(["廠商"], [["木聲文化"]], ["廠商名稱"]);
    assert.equal(candidates[0].contactMethod, null);
    assert.equal(candidates[0].email, null);
  });

  it("偵測到停止聯絡（Golden 11）", () => {
    const row = golden12().candidates.find((c) => c.vendorName === "稻禾餐飲")!;
    assert.equal(row.stopContact, true);
  });

  it("完全相同的列自動去除並記下列數，空白列不算", () => {
    const prepared = prepareSource("a.xlsx", ["廠商", "Email"], [["全家", "a@b.com"], [" 全家 ", "a@b.com"], ["", ""], ["萊爾富", ""]]);
    assert.equal(prepared.rows.length, 2);
    assert.equal(prepared.exactDuplicates, 1);
    assert.equal(prepared.blankRows, 1);
  });
});

describe("分類", () => {
  it("Golden 12 列：直接寫入 7、疑似重複 2 組（01/02 名稱相似、03/04 名稱相同資料一致）、缺名稱 1", () => {
    const { candidates } = golden12();
    const result = classifyRows(candidates, []);
    assert.deepEqual(result.direct.map((r) => r.rowNumber), [6, 7, 9, 10, 11, 12, 13]);
    assert.deepEqual(result.noName.map((r) => r.rowNumber), [8]);
    assert.deepEqual(result.groups.map((g) => [g.code, g.zone, g.rowIds]), [
      ["DUP-01", "C", ["R2", "R3"]],
      ["DUP-02", "A", ["R4", "R5"]],
    ]);
    assert.equal(result.groups[0].conflicts.every((c) => c.defaultValue === null), true); // C 區不給預設
  });

  it("跟廠商名單既有廠商同名就是疑似重複，不自動更新；資料不同時是 B 區，預設用既有廠商現有的值", () => {
    const { candidates } = golden12();
    const existing = [existingVendor({ email: "old@example.com", contactMethod: "Email" })];
    const result = planImport({ candidates, failed: [], existing, exactDuplicates: 0, batch });
    assert.equal(result.plan.vendorsUpdate.length, 0);
    const group = result.classification.groups.find((g) => g.existing.length === 1)!;
    assert.equal(group.zone, "B");
    const email = group.conflicts.find((c) => c.field === "Email")!;
    assert.equal(email.defaultValue, "old@example.com");
  });

  it("B 區沒有既有廠商時，預設用日期最新的那列", () => {
    const { candidates } = washAll(["廠商", "Email", "日期"], [
      ["青丘烘焙", "old@x.com", "2024/09/01"],
      ["青丘烘焙", "new@x.com", "2025/09/01"],
    ], ["廠商名稱", "Email", "舊日期"]);
    const [group] = classifyRows(candidates, []).groups;
    assert.equal(group.zone, "B");
    assert.equal(group.conflicts.find((c) => c.field === "Email")!.defaultValue, "new@x.com");
  });
});

describe("疑似重複不能串成一大組（12/16 下午回報）", () => {
  // 重現：一個分頁並排了兩張表，同一列左邊是 A 家、右邊是 B 家；名稱取左邊、Email 取右邊，
  // 就出現「甜點盒」配上「示範設計」「東尼小舖」的 Email。以前同名、同 Email 都直接 union，
  // 示範設計 —Email— 甜點盒 —名稱— 甜點盒 —Email— 東尼小舖，五列被串成同一組。
  const twoSheets = () => {
    const a = washAll(["廠商", "Email"], [
      ["示範設計", "service@design.example.com"],
      ["東尼小舖", "cs@tony.example.com"],
      ["甜點盒", "service@sweetbox.example.com"],
    ], ["廠商名稱", "Email"], "總表").candidates.map((c) => ({ ...c, id: `S1-${c.id}` }));
    const b = washAll(["廠商", "Email"], [
      ["甜點盒", "service@design.example.com"],
      ["甜點盒", "cs@tony.example.com"],
    ], ["廠商名稱", "Email"], "合作廠商").candidates.map((c) => ({ ...c, id: `S2-${c.id}` }));
    return [...a, ...b];
  };

  it("同 Email、不同名稱的列各自成一組（Email 相同、名稱不同），不跟同名的組串在一起", () => {
    const result = classifyRows(twoSheets(), []);
    assert.deepEqual(result.groups.map((g) => g.rowIds), [["S1-R2", "S2-R2"], ["S1-R3", "S2-R3"]]);
    assert.ok(result.groups.every((g) => g.rowIds.length === 2));
    assert.ok(result.groups.every((g) => g.zone === "C"));
    assert.match(result.groups[0].evidence[0], /^Email 相同、名稱不同/u);
    assert.ok(result.groups.every((g) => !g.evidence.some((line) => line.startsWith("Email 不同"))));
    // 自己的 Email 那一列甜點盒沒有可疑的對象：直接寫入
    assert.deepEqual(result.direct.map((r) => r.id), ["S1-R4"]);
  });

  it("名稱相同、Email 一致或不同的列仍在同一組；名稱互相包含又同 Email 也是同一組（不算 Email 衝突）", () => {
    const { candidates } = washAll(["廠商", "Email"], [
      ["甜點盒", "a@sweetbox.example.com"],
      ["甜點盒", "b@sweetbox.example.com"],
      ["全家", "fm@example.com"],
      ["全家便利商店", "fm@example.com"],
    ], ["廠商名稱", "Email"]);
    const groups = classifyRows(candidates, []).groups;
    assert.deepEqual(groups.map((g) => g.rowIds), [["R2", "R3"], ["R4", "R5"]]);
    assert.match(groups[0].evidence.join("；"), /Email 不同/u);
    assert.match(groups[1].evidence.join("；"), /名稱相似.*Email 相同/u);
  });

  it("跟廠商名單既有廠商同 Email、不同名稱：自成一組，不把既有廠商的同名列也串進來", () => {
    const { candidates } = washAll(["廠商", "Email"], [
      ["甜點盒", "hello@qingqiu.example.com"],
      ["青丘烘焙", ""],
    ], ["廠商名稱", "Email"]);
    const existing = [existingVendor({ email: "hello@qingqiu.example.com" })];
    const groups = classifyRows(candidates, existing).groups;
    assert.deepEqual(groups.map((g) => [g.rowIds, g.existing.map((v) => v.id)]), [[["R2"], ["V-0001"]]]);
    assert.match(groups[0].evidence[0], /^Email 相同、名稱不同/u);
  });
});

describe("寫入計畫與驗算", () => {
  it("第一階段：直接寫入的列寫進廠商名單，每一列都在封存區留底；驗算對得上", () => {
    const { candidates, prepared } = golden12();
    const failed = [{ id: "R99", rowNumber: 99, source: "golden.xlsx", raw: { 公司: "某店" } }];
    const result = planImport({ candidates, failed, existing: [], exactDuplicates: prepared.exactDuplicates, batch });
    assert.equal(result.plan.vendorsCreate.length, 7);
    assert.deepEqual(result.plan.vendorsCreate.map((v) => v.廠商ID).slice(0, 2), ["V-0001", "V-0002"]);
    assert.equal(result.plan.stagingAppend.length, 13);
    const status = STAGING_COLUMNS.indexOf("確認狀態");
    const reason = STAGING_COLUMNS.indexOf("待確認原因");
    const counts = new Map<string, number>();
    for (const row of result.plan.stagingAppend) counts.set(String(row[status]), (counts.get(String(row[status])) ?? 0) + 1);
    assert.deepEqual(Object.fromEntries(counts), { 已寫入: 7, 待處理: 5, 不匯入: 1 });
    assert.ok(result.plan.stagingAppend.some((row) => String(row[reason]) === "整理失敗"));
    assert.equal(result.summary.stopContact, 1);
    assert.equal(result.summary.noContact, 0);
    assert.equal(isBalanced(result.summary), true);
    assert.equal(isBalanced({ ...result.summary, writtenRows: result.summary.writtenRows - 1 }), false);
    const stop = result.plan.vendorsCreate.find((v) => v.廠商名稱 === "稻禾餐飲")!;
    assert.equal(stop.廠商主動要求停止聯絡, "是");
  });

  it("備註格式：每列一行【舊資料】活動｜狀態｜日期", () => {
    const { candidates } = golden12();
    const vendor = planImport({ candidates, failed: [], existing: [], exactDuplicates: 0, batch })
      .plan.vendorsCreate.find((v) => v.廠商名稱 === "星軌科技")!;
    assert.match(String(vendor.備註), /【舊資料】運動會｜拒絕｜2025-09-03$/u);
  });

  it("合併（A 區）：依日期由舊到新，看不懂的日期寫原文、放最後；封存區改成已寫入", () => {
    const { candidates } = golden12();
    const first = planImport({ candidates, failed: [], existing: [], exactDuplicates: 0, batch });
    const decisions = mergeAllInZone(first.classification.groups, "A", {});
    const second = planDuplicates({ groups: first.classification.groups, decisions, candidates, existing: [], batch });
    assert.deepEqual(second.blockers, []);
    const [vendor] = second.plan.vendorsCreate;
    assert.equal(vendor.廠商名稱, "青丘烘焙");
    // 活動｜狀態｜日期的行（M3 起舊表備註欄也用【舊資料】開頭，另外檢查）
    const all = String(vendor.備註).split("\n");
    const lines = all.filter((line) => line.startsWith("【舊資料】") && line.includes("｜"));
    assert.deepEqual(lines, ["【舊資料】迎新晚會｜願意談｜2025-09-08", "【舊資料】迎新晚會｜已談過｜9/8"]);
    assert.ok(all.some((line) => /^【舊資料】備註（雜）：/u.test(line)), "舊表備註欄的內容也要寫進備註");
    assert.equal(second.plan.stagingUpdate.length, 2);
    assert.equal(second.plan.stagingUpdate[0].changes.確認狀態, "已寫入");
    assert.equal(second.plan.stagingUpdate[0].changes.合併決定, "同一廠商，往來紀錄都保留");
    assert.equal(second.summary.duplicateGroups, 1); // DUP-01 沒決定＝略過
    assert.equal(second.summary.writtenRows, 2);
  });

  it("合併進既有廠商：沒選中的值寫進聯絡備註，原本的備註保留、只往後加", () => {
    const { candidates } = golden12();
    const existing = [existingVendor({ email: "old@example.com", contactMethod: "Email", notes: "去年有合作", stopContact: false })];
    const first = planImport({ candidates, failed: [], existing, exactDuplicates: 0, batch });
    const group = first.classification.groups.find((g) => g.existing.length === 1)!;
    const result = planDuplicates({
      groups: [group],
      decisions: { [group.signature]: { kind: "merge" } },
      candidates, existing, batch,
    });
    assert.deepEqual(result.blockers, []);
    const [update] = result.plan.vendorsUpdate;
    assert.equal(update.vendorId, "V-0001");
    assert.equal(update.changes.Email, undefined); // 預設沿用既有的值
    assert.match(String(update.changes.聯絡備註), /其他 Email：hello@example\.com/u);
    assert.match(String(update.changes.備註), /^去年有合作\n/u);
    assert.equal(result.plan.vendorsCreate.length, 0);
  });

  it("停止聯絡只能從否改成是，不能反過來", () => {
    const rows = washAll(["廠商", "狀態"], [["稻禾餐飲", "不要再聯絡"]], ["廠商名稱", "舊狀態"]).candidates;
    const plan = (stop: boolean, rowStop: boolean) => {
      const existing = [existingVendor({ name: "稻禾餐飲", stopContact: stop })];
      const candidates = rows.map((r) => ({ ...r, stopContact: rowStop }));
      const [group] = classifyRows(candidates, existing).groups;
      return planDuplicates({ groups: [group], decisions: { [group.signature]: { kind: "merge" } }, candidates, existing, batch })
        .plan.vendorsUpdate[0]?.changes.廠商主動要求停止聯絡;
    };
    assert.equal(plan(false, true), "是");
    assert.equal(plan(true, false), undefined);
  });

  it("名稱相同卻選「不同廠商」：沒改名就擋下，改名後才寫入", () => {
    const { candidates } = washAll(["廠商", "Email"], [["全家", "a@x.com"], ["全家", "b@x.com"]], ["廠商名稱", "Email"]);
    const [group] = classifyRows(candidates, []).groups;
    const blocked = planDuplicates({ groups: [group], decisions: { [group.signature]: { kind: "separate" } }, candidates, existing: [], batch });
    assert.equal(blocked.blockers.length, 1);
    assert.equal(blocked.plan.vendorsCreate.length, 0);
    const renamed = planDuplicates({
      groups: [group],
      decisions: { [group.signature]: { kind: "separate", names: { R3: "全家（公館店）" } } },
      candidates, existing: [], batch,
    });
    assert.deepEqual(renamed.blockers, []);
    assert.deepEqual(renamed.plan.vendorsCreate.map((v) => v.廠商名稱), ["全家", "全家（公館店）"]);
    assert.equal(renamed.plan.stagingUpdate[0].changes.合併決定, "不同廠商，不合併");
  });

  it("選「不同廠商」時名稱留空＝這列不匯入（標不匯入、算進 droppedRows）；全部留空也可以；有名稱的列仍要不重複", () => {
    const { candidates } = washAll(["廠商", "Email"], [["全家", "a@x.com"], ["全家", "b@x.com"], ["全家", "c@x.com"]], ["廠商名稱", "Email"]);
    const first = planImport({ candidates, failed: [], existing: [], exactDuplicates: 0, batch });
    const [group] = first.classification.groups;
    const plan = (names: Record<string, string>) => planDuplicates({
      groups: [group], decisions: { [group.signature]: { kind: "separate", names } }, candidates, existing: [], batch,
    });
    const one = plan({ R3: "", R4: "全家（公館店）" });
    assert.deepEqual(one.blockers, []);
    assert.deepEqual(one.plan.vendorsCreate.map((v) => v.廠商名稱), ["全家", "全家（公館店）"]);
    const dropped = one.plan.stagingUpdate.find((u) => u.stagingId.endsWith("-R3"))!;
    assert.equal(dropped.changes.確認狀態, "不匯入");
    assert.equal(dropped.changes.待確認原因, "公關長選擇不匯入");
    assert.equal(one.summary.droppedRows, 1);
    assert.equal(one.summary.writtenRows, 2);
    assert.ok(isBalanced(combineSummaries(first.summary, one.summary)));

    const all = plan({ R2: "", R3: " ", R4: "" });
    assert.deepEqual(all.blockers, []);
    assert.equal(all.plan.vendorsCreate.length, 0);
    assert.equal(all.plan.stagingUpdate.length, 3);
    assert.equal(all.summary.droppedRows, 3);
    assert.ok(isBalanced(combineSummaries(first.summary, all.summary)));

    const clash = plan({ R2: "", R3: "全家", R4: "全家" });
    assert.deepEqual(clash.blockers[0].rowIds, ["R3", "R4"]);
  });

  it("C 區沒選不一致欄位的值就不能合併；選了就可以，新增一家", () => {
    const { candidates } = golden12();
    const [group] = classifyRows(candidates, []).groups; // 全家便利商店／全家
    const missing = planDuplicates({ groups: [group], decisions: { [group.signature]: { kind: "merge" } }, candidates, existing: [], batch });
    assert.match(missing.blockers[0].message, /名稱/u);
    const ok = planDuplicates({
      groups: [group],
      decisions: { [group.signature]: { kind: "merge", target: NEW_VENDOR, fields: { 廠商名稱: "全家便利商店" } } },
      candidates, existing: [], batch,
    });
    assert.deepEqual(ok.blockers, []);
    assert.equal(ok.plan.vendorsCreate[0].廠商名稱, "全家便利商店");
    assert.match(String(ok.plan.vendorsCreate[0].聯絡備註), /其他名稱：全家/u);
  });
});

describe("備註工具", () => {
  it("三段都空就不寫；只往後加、不重複", () => {
    assert.equal(legacyLine({ event: "", status: "", date: null, dateRaw: "" }), null);
    assert.equal(legacyLine({ event: "迎新", status: "", date: null, dateRaw: "" }), "【舊資料】迎新｜｜");
    assert.deepEqual(legacyLines([
      { event: "B", status: "", date: "2025-01-01", dateRaw: "" },
      { event: "A", status: "", date: "2024-01-01", dateRaw: "" },
    ]), ["【舊資料】A｜｜2024-01-01", "【舊資料】B｜｜2025-01-01"]);
    assert.equal(appendNotes("原本\n【舊資料】A｜｜", ["【舊資料】A｜｜", "新的"]), "原本\n【舊資料】A｜｜\n新的");
  });
});

describe("舊資料封存區讀回來（補寫）", () => {
  it("有欄位對應：用原始資料重算，AI 拆的結果沿用封存區的值", () => {
    const { candidates, keys } = washAll(["廠商", "電話", "職稱"], [["全家", "02-2345-6789", "店長"]], ["廠商名稱", "電話", "窗口職稱"]);
    const original: VendorCandidate = { ...candidates[0], contactPerson: "王小明" };
    const cells = newStagingRow(original, original, { kind: "duplicate", groupCode: "DUP-01" }, batch);
    const record = readStagingRecord(cells)!;
    assert.equal(record.kind, "duplicate");
    const map: SourceMap = { source: "golden.xlsx", keys, targets: ["廠商名稱", "電話", "窗口職稱"] };
    const back = candidateFromStaging(record, map);
    assert.equal(back.phone, "02-2345-6789");
    assert.equal(back.title, "店長");
    assert.equal(back.contactPerson, "王小明");
    assert.equal(back.stagingId, `${batch.batchId}-R2`);
  });

  it("舊版匯入的列（沒有欄位對應）：用封存區記的值重新分類", () => {
    const cells = STAGING_COLUMNS.map((column) => ({
      暫存ID: "IMP-20261213-090000-15", 匯入批次: "IMP-20261213-090000", 來源檔名: "old.xlsx", 原始列號: 15,
      廠商名稱: "紙舟印刷", 主要聯絡方式: "Email", Email: "printing@example.com", 聯絡日期: "2025-10-02",
      舊活動標籤: "系迎新", 聯絡狀態候選: "待釐清（原文：已合作）", 廠商停止聯絡: "否", 原始資料: "{}",
      待確認原因: "舊狀態不能直接採用", 確認狀態: "待處理",
    } as Record<string, string | number>)[column] ?? "");
    const record = readStagingRecord(cells)!;
    assert.equal(record.kind, "legacy");
    const row = candidateFromStaging(record, null);
    assert.equal(row.email, "printing@example.com");
    const result = planImport({ candidates: [row], failed: [], existing: [], exactDuplicates: 0, batch });
    assert.equal(result.plan.stagingAppend.length, 0); // 已經在封存區：改那一列，不新增
    assert.equal(result.plan.stagingUpdate[0].stagingId, "IMP-20261213-090000-15");
    assert.equal(result.plan.stagingUpdate[0].changes.確認狀態, "已寫入");
    assert.match(String(result.plan.vendorsCreate[0].備註), /【舊資料】系迎新｜已合作｜2025-10-02/u);
  });
});
