// 讀舊資料封存區（試算表「5. 舊資料暫存」）裡「待處理」的列（D-041）。只能在伺服器端 import；呼叫端要先確認是公關長。
//
// 待處理分三種（看「待確認原因」開頭，staging-row.ts）：
//   duplicate 疑似重複　failed 整理失敗　legacy 舊版匯入（D-025 逐列確認時代）留下的
// 「不匯入」（缺廠商名稱）不算待處理。

import { readStagingRows, type StagingReadClient } from "../sheets/staging-read.ts";
import { isValidSourceMap, type SourceMap } from "./column-map.ts";
import { readStagingRecord, type PendingKind, type StagingRecord } from "./staging-row.ts";
import { STAGING_COLUMNS } from "../washing/staging.ts";

export interface PendingRecord extends StagingRecord {
  /** 封存區實際的列號（更新那一列用） */
  sheetRow: number;
}

export interface PendingData {
  records: PendingRecord[];
  /** 封存區所有列的暫存ID → 列號（含已寫入、不匯入的列） */
  rowOf: Record<string, number>;
  /** 讀不出暫存ID或原始資料的待處理列數：不處理，交給開發者核對 */
  unreadable: number;
  /** 暫存ID 重複的待處理列：不處理 */
  duplicateIds: number;
}

export async function readPending(client: StagingReadClient): Promise<PendingData> {
  const rows = await readStagingRows(client);
  const statusIndex = STAGING_COLUMNS.indexOf("確認狀態");
  const idIndex = STAGING_COLUMNS.indexOf("暫存ID");
  const rowOf: Record<string, number> = {};
  const seen = new Map<string, number>();
  for (const { rowNumber, values } of rows) {
    const id = String(values[idIndex] ?? "").trim();
    if (!id) continue;
    seen.set(id, (seen.get(id) ?? 0) + 1);
    rowOf[id] = rowNumber;
  }
  const records: PendingRecord[] = [];
  let unreadable = 0;
  let duplicateIds = 0;
  for (const { rowNumber, values } of rows) {
    if (String(values[statusIndex] ?? "").trim() !== "待處理") continue;
    const record = readStagingRecord(values);
    if (!record) {
      unreadable += 1;
      continue;
    }
    if ((seen.get(record.stagingId) ?? 0) > 1) {
      duplicateIds += 1;
      continue;
    }
    records.push({ ...record, sheetRow: rowNumber });
  }
  return { records, rowOf, unreadable, duplicateIds };
}

export function countPending(records: readonly { kind: PendingKind }[]): Record<PendingKind, number> {
  const counts: Record<PendingKind, number> = { duplicate: 0, failed: 0, legacy: 0 };
  for (const { kind } of records) counts[kind] += 1;
  return counts;
}

/** import_batch 存的欄位對應（批次編號 → SourceMap[]）裡，找這一列的來源 */
export function mapFor(record: Pick<StagingRecord, "batchId" | "source">, mappings: Record<string, unknown>): SourceMap | null {
  const list = mappings[record.batchId];
  if (!Array.isArray(list)) return null;
  const found = list.find((item) => isValidSourceMap(item) && item.source === record.source);
  return found && isValidSourceMap(found) ? found : null;
}
