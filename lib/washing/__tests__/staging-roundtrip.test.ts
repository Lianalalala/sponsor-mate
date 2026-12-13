// 舊資料封存區（試算表「5. 舊資料暫存」）存進去再讀回來，內容不變。
// 12/13 匯入改版前留在封存區的列（包括正式站那 395 列），補寫時要靠這個讀回來（D-041）。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { washTable, type ColumnMapping } from "../pipeline.ts";
import { fromStagingRow, toStagingRow } from "../staging.ts";
import { importSourceLabel } from "../write-plan.ts";

const batch = {
  batchId: "IMP-20261113-100000",
  sourceName: "old.xlsx",
  createdAt: "2026-11-13T10:00:00.000Z",
  createdBy: "lead@example.com",
};

describe("封存區的列讀回來", () => {
  const golden = JSON.parse(
    readFileSync(new URL("./golden.json", import.meta.url), "utf8"),
  ) as { raw: string[][] };
  const [goldenHeaders, ...goldenRows] = golden.raw;
  const goldenMapping: ColumnMapping = {
    legacyId: [0],
    vendorName: [1],
    contact: [2],
    contactDate: [3],
    status: [4],
    sponsorship: [5],
    eventLabel: [6],
    owner: [7],
    notes: [8],
  };
  const { rows } = washTable({ headers: goldenHeaders, rows: goldenRows }, goldenMapping);

  it("Golden 12 筆存進封存區再讀回來，處置、狀態、聯絡方式都一樣", () => {
    for (const row of rows) {
      const back = fromStagingRow(toStagingRow(row, batch));
      assert.equal(back.stagingId, `${batch.batchId}-${row.rowNumber}`);
      assert.equal(back.vendorName, row.vendorName);
      assert.equal(back.email.value, row.email.value);
      assert.equal(back.email.check, row.email.check);
      assert.equal(back.contactMethod, row.contactMethod);
      assert.equal(back.date.iso, row.date.iso);
      assert.equal(back.date.check, row.date.check);
      assert.equal(back.status.label, row.status.label);
      assert.equal(back.vendorStopContact, row.vendorStopContact);
      assert.equal(back.contactValidity, row.contactValidity);
      // 疑似重複要跟這一批放在一起重新分組，所以單筆讀回來時不比對
      if (!row.duplicateGroup) assert.equal(back.disposition, row.disposition, `舊序 ${row.legacyId}`);
    }
  });

  it("資料來源帶批次編號，之後找得到這批寫了哪些列", () => {
    assert.equal(importSourceLabel(batch.batchId), "Excel 匯入｜IMP-20261113-100000");
  });
});
