// 寄出後確保③有這家廠商×活動的一列（用假的 Sheets client，不連 Google）
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { SheetCell } from "../../sheets/transport.ts";
import { RECORD_COLUMNS } from "../../washing/write-plan.ts";
import { ensureSentRecord, RecordConflictError } from "../record.ts";

function fakeClient(dataRows: SheetCell[][]) {
  const appended: SheetCell[][] = [];
  const updated: { range: string; values: readonly (readonly SheetCell[])[] }[] = [];
  return {
    appended, updated,
    readValues: async () => [[...RECORD_COLUMNS], RECORD_COLUMNS.map(() => "說明"), ...dataRows],
    appendRows: async (_range: string, rows: readonly (readonly SheetCell[])[]) => { appended.push(...rows.map((r) => [...r])); return {}; },
    updateRanges: async (data: readonly { range: string; values: readonly (readonly SheetCell[])[] }[]) => { updated.push(...data); return {}; },
  };
}
const row = (values: Partial<Record<(typeof RECORD_COLUMNS)[number], SheetCell>>) => RECORD_COLUMNS.map((c) => values[c] ?? "");
const input = { vendorId: "V-0001", vendorName: "測試廠商", eventId: "E-0001", eventName: "熠酉未燼", sentAt: "2026-12-12T10:00:00.000Z", actor: "lead@example.com", now: "2026-12-12T10:00:05.000Z" };

describe("寄出後的③往來紀錄", () => {
  it("沒有這一列 → 新增，ID 接在最大 R- 編號後面，狀態「已寄出・尚未回覆」", async () => {
    const client = fakeClient([row({ 往來ID: "R-0007", 廠商ID: "V-0002", 活動ID: "E-0001" })]);
    assert.equal(await ensureSentRecord(client, input), "R-0008");
    const added = client.appended[0];
    assert.equal(added[RECORD_COLUMNS.indexOf("聯絡狀態")], "已寄出・尚未回覆");
    assert.equal(added[RECORD_COLUMNS.indexOf("寄信次數")], 1);
  });
  it("已經有、狀態是未聯絡 → 改狀態、寄信次數 +1，不新增", async () => {
    const client = fakeClient([row({ 往來ID: "R-0003", 廠商ID: "V-0001", 活動ID: "E-0001", 聯絡狀態: "未聯絡", 寄信次數: "0" })]);
    assert.equal(await ensureSentRecord(client, input), "R-0003");
    assert.equal(client.appended.length, 0);
    assert.ok(client.updated.some((u) => u.values[0][0] === "已寄出・尚未回覆"));
    assert.ok(client.updated.some((u) => u.values[0][0] === 1));
  });
  it("同一封信重跑（最後寄信時間相同）→ 不重複加次數", async () => {
    const client = fakeClient([row({ 往來ID: "R-0003", 廠商ID: "V-0001", 活動ID: "E-0001", 聯絡狀態: "已寄出・尚未回覆", 寄信次數: "1", 最後寄信時間: input.sentAt })]);
    await ensureSentRecord(client, input);
    assert.equal(client.updated.length, 0);
  });
  it("同一家廠商×活動有兩列 → 丟錯，不猜", async () => {
    const dup = row({ 往來ID: "R-0003", 廠商ID: "V-0001", 活動ID: "E-0001" });
    await assert.rejects(ensureSentRecord(fakeClient([dup, { ...dup }]), input), RecordConflictError);
  });
});
