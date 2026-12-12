// 寄出後確保③往來紀錄有「這家廠商 × 這個活動」的一列（12/12）。只能在伺服器端 import。
// 蘇的④ Worker 寫④之前會核對③有這一列；原本的流程沒有任何地方建立③，所以寄出後在這裡補上。
//
// ・沒有這一列：新增，聯絡狀態「已寄出・尚未回覆」、處理決策「繼續追蹤」、寄信次數 1
// ・已經有：聯絡狀態是空白或「未聯絡」才改成「已寄出・尚未回覆」；同一封信（最後寄信時間相同）重跑不會重複加次數
// ・找到兩列以上：資料有問題，丟錯交人工處理，不猜是哪一列
// 寫入用 RAW；④的「信件 ID」由 Worker 另外寫，不在這裡碰④。

import type { SheetCell } from "../sheets/transport.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { RECORD_COLUMNS, type RecordColumn } from "../washing/write-plan.ts";

export interface RecordSheetClient {
  readValues(range: string): Promise<SheetCell[][]>;
  appendRows(range: string, rows: readonly (readonly SheetCell[])[]): Promise<unknown>;
  updateRanges(data: readonly { range: string; values: readonly (readonly SheetCell[])[] }[]): Promise<unknown>;
}

export class RecordConflictError extends Error {
  constructor(message: string) { super(message); this.name = "RecordConflictError"; }
}

const SENT_STATUS = "已寄出・尚未回覆";
const col = (name: RecordColumn) => RECORD_COLUMNS.indexOf(name);
const letter = (index: number) => String.fromCharCode(65 + index);
const text = (cell: SheetCell | undefined) => (cell === undefined || cell === null ? "" : String(cell).trim());

export async function ensureSentRecord(client: RecordSheetClient, input: {
  vendorId: string; vendorName: string; eventId: string; eventName: string; sentAt: string; actor: string; now: string;
}): Promise<string> {
  const table = await client.readValues(`'${SHEET_NAMES.records}'`);
  const header = table[0] ?? [];
  if (RECORD_COLUMNS.some((c, i) => text(header[i]) !== c)) throw new RecordConflictError("③往來紀錄的標題列跟系統不一致");
  const rows = table.slice(2).map((cells, i) => ({ cells, rowNumber: i + 3 }));
  const matches = rows.filter(({ cells }) => text(cells[col("廠商ID")]) === input.vendorId && text(cells[col("活動ID")]) === input.eventId);
  if (matches.length > 1) throw new RecordConflictError("③有兩列以上是同一家廠商、同一個活動");

  if (matches.length === 1) {
    const { cells, rowNumber } = matches[0];
    const id = text(cells[col("往來ID")]);
    if (!id) throw new RecordConflictError("③那一列沒有往來ID");
    const updates: { column: RecordColumn; value: SheetCell }[] = [];
    const status = text(cells[col("聯絡狀態")]);
    if (!status || status === "未聯絡") updates.push({ column: "聯絡狀態", value: SENT_STATUS });
    if (text(cells[col("最後寄信時間")]) !== input.sentAt) {
      const count = Number(text(cells[col("寄信次數")]) || "0");
      updates.push({ column: "寄信次數", value: (Number.isFinite(count) ? count : 0) + 1 });
      updates.push({ column: "最後寄信時間", value: input.sentAt });
    }
    if (updates.length > 0) {
      updates.push({ column: "最後更新時間", value: input.now }, { column: "最後更新人", value: input.actor });
      await client.updateRanges(updates.map((u) => ({ range: `'${SHEET_NAMES.records}'!${letter(col(u.column))}${rowNumber}`, values: [[u.value]] })));
    }
    return id;
  }

  let max = 0;
  for (const { cells } of rows) { const m = /^R-(\d+)$/.exec(text(cells[col("往來ID")])); if (m) max = Math.max(max, Number(m[1])); }
  const id = `R-${String(max + 1).padStart(4, "0")}`;
  const row: Record<RecordColumn, SheetCell> = Object.fromEntries(RECORD_COLUMNS.map((c) => [c, ""])) as Record<RecordColumn, SheetCell>;
  Object.assign(row, {
    往來ID: id, 廠商ID: input.vendorId, 廠商名稱: input.vendorName, 活動ID: input.eventId, 活動名稱: input.eventName,
    聯絡狀態: SENT_STATUS, 處理決策: "繼續追蹤", 寄信次數: 1, 最後寄信時間: input.sentAt,
    資料來源: "系統寄信", 最後更新時間: input.now, 最後更新人: input.actor,
  });
  await client.appendRows(`'${SHEET_NAMES.records}'`, [RECORD_COLUMNS.map((c) => row[c])]);
  return id;
}
