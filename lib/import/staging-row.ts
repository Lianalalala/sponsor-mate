// 舊資料封存區（試算表分頁「5. 舊資料暫存」，35 欄）的一列 ↔ 匯入的廠商候選資料（D-041）。純函式。
//
// 不新增下拉選項（既有社團試算表的「確認狀態」「合併決定」是 strict 下拉選單）：
//   直接寫入／合併完成 → 確認狀態「已寫入」
//   疑似重複、整理失敗 → 「待處理」，原因寫在「待確認原因」開頭
//   缺廠商名稱       → 「不匯入」
// 舊資料封存區沒有電話、窗口職稱、產業類別、備註欄：讀回來時用「原始資料」＋當初的欄位對應重算。
//
// 寫入 Google Sheets 時必須用 valueInputOption: RAW，以 = 開頭的舊資料才不會被當成公式。

import { isContactMethod } from "../washing/contact.ts";
import { cleanDate } from "../washing/date.ts";
import { cleanEmail } from "../washing/email.ts";
import { STAGING_COLUMNS, type StagingCell, type StagingColumn } from "../washing/staging.ts";
import { statusRawFromLabel } from "../washing/status.ts";
import type { SourceMap } from "./column-map.ts";
import { washVendorRow, type VendorCandidate } from "./vendor-row.ts";

/** 「待確認原因」的開頭；/import 的待處理提示靠這個分類 */
export const PENDING_REASON = {
  duplicate: "疑似重複",
  failed: "整理失敗",
  noName: "缺廠商名稱",
  /** 疑似重複頁選「不同廠商」時把名稱留空＝這列不匯入 */
  dropped: "公關長選擇不匯入",
} as const;

/** 合併決定沿用既有下拉選項（D-023 的三個選項，匯入只用其中兩個） */
export const MERGE_DECISION_CELL = {
  merge: "同一廠商，往來紀錄都保留",
  separate: "不同廠商，不合併",
} as const;

export type StagingOutcome =
  | { kind: "written"; vendorId: string; mergeDecision?: keyof typeof MERGE_DECISION_CELL }
  | { kind: "duplicate"; groupCode: string }
  | { kind: "failed" }
  | { kind: "noName" }
  /** 疑似重複頁選「不同廠商」、名稱留空：不匯入（不算待處理） */
  | { kind: "dropped" };

export interface StagingBatch {
  batchId: string;
  createdAt: string;
  createdBy: string;
}

export function stagingIdOf(batchId: string, rowId: string): string {
  return `${batchId}-${rowId}`;
}

function outcomeCells(outcome: StagingOutcome, stop: boolean): Partial<Record<StagingColumn, StagingCell>> {
  switch (outcome.kind) {
    case "written":
      return {
        匯入處置: stop ? "可暫存／禁止聯絡" : "可暫存",
        待確認原因: `已寫進廠商名單（${outcome.vendorId}）`,
        合併決定: outcome.mergeDecision ? MERGE_DECISION_CELL[outcome.mergeDecision] : "",
        確認狀態: "已寫入",
      };
    case "duplicate":
      return { 匯入處置: "待人工覆核", 待確認原因: `${PENDING_REASON.duplicate}（${outcome.groupCode}）`, 疑似重複群組: outcome.groupCode, 合併決定: "", 確認狀態: "待處理" };
    case "failed":
      return { 匯入處置: "待人工覆核", 待確認原因: PENDING_REASON.failed, 確認狀態: "待處理" };
    case "noName":
      return { 匯入處置: "阻擋正式匯入", 待確認原因: PENDING_REASON.noName, 確認狀態: "不匯入" };
    case "dropped":
      return { 匯入處置: "阻擋正式匯入", 待確認原因: PENDING_REASON.dropped, 合併決定: "", 確認狀態: "不匯入" };
  }
}

/** 新的一列（依 STAGING_COLUMNS 的順序）。整理失敗的列只有原文，candidate 傳 null */
export function newStagingRow(
  input: { id: string; rowNumber: number; source: string; raw: Record<string, string> },
  candidate: VendorCandidate | null,
  outcome: StagingOutcome,
  batch: StagingBatch,
): StagingCell[] {
  const c = candidate;
  const cells: Record<StagingColumn, StagingCell> = {
    暫存ID: stagingIdOf(batch.batchId, input.id),
    匯入批次: batch.batchId,
    來源檔名: input.source,
    原始列號: input.rowNumber,
    舊序: "",
    匯入處置: "",
    待確認原因: "",
    廠商名稱: c?.vendorName ?? "",
    主要聯絡方式: c?.contactMethod ?? "",
    主要聯絡資訊: c && c.contactMethod && c.contactMethod !== "Email" ? c.contactInfo : "",
    Email: c?.email ?? "",
    Email檢核: c ? (c.email ? "格式有效" : c.contactNote ? "格式無效" : "沒有 Email") : "",
    聯絡窗口: c?.contactPerson ?? "",
    窗口有效性: c?.contactPerson ? "未驗證" : "未提供",
    其他聯絡管道: c?.otherChannels ?? "",
    聯絡備註: c?.contactNote ?? "",
    聯絡日期: c?.legacy.date ?? "",
    日期檢核: c ? (c.legacy.date ? "格式有效" : c.legacy.dateRaw ? `看不懂的日期：${c.legacy.dateRaw}` : "日期缺漏") : "",
    舊活動標籤: c?.legacy.event ?? "",
    對應活動ID: "",
    聯絡狀態候選: c?.legacy.status ?? "",
    狀態可直接採用: "否",
    處理決策候選: c?.stopContact ? "停止追蹤" : "待確認",
    廠商停止聯絡: c?.stopContact ? "是" : "否",
    "現金金額（NTD）": "",
    實物品項: "",
    實物數量: "",
    單位: "",
    疑似重複群組: "",
    合併決定: "",
    原負責人: "",
    原始資料: JSON.stringify(input.raw),
    確認狀態: "",
    建立時間: batch.createdAt,
    建立人: batch.createdBy,
    ...outcomeCells(outcome, c?.stopContact ?? false),
  };
  return STAGING_COLUMNS.map((column) => cells[column]);
}

/** 已經在封存區的一列：只改結果相關的欄位（不改原始資料、建立時間） */
export function stagingChanges(
  candidate: VendorCandidate | null,
  outcome: StagingOutcome,
): Partial<Record<StagingColumn, StagingCell>> {
  const changes = outcomeCells(outcome, candidate?.stopContact ?? false);
  if (outcome.kind !== "duplicate") changes.疑似重複群組 = "";
  return changes;
}

export type PendingKind = "duplicate" | "failed" | "legacy";

/** 待處理的列屬於哪一種；舊版匯入（D-025 逐列確認時代）留下的列兩種開頭都不是 */
export function pendingKindOf(reason: string): PendingKind {
  if (reason.startsWith(PENDING_REASON.duplicate)) return "duplicate";
  if (reason.startsWith(PENDING_REASON.failed)) return "failed";
  return "legacy";
}

export interface StagingRecord {
  stagingId: string;
  batchId: string;
  source: string;
  rowNumber: number;
  raw: Record<string, string>;
  kind: PendingKind;
  /** 封存區記的值（給沒有欄位對應的舊版列用） */
  cell: (column: StagingColumn) => string;
}

/** 讀封存區的一列；暫存ID、原始資料讀不出來就回傳 null（交給開發者核對） */
export function readStagingRecord(values: readonly unknown[]): StagingRecord | null {
  const cell = (column: StagingColumn) => String(values[STAGING_COLUMNS.indexOf(column)] ?? "").trim();
  const stagingId = cell("暫存ID");
  if (!stagingId) return null;
  let raw: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(cell("原始資料") || "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    raw = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, typeof v === "string" ? v : String(v ?? "")]));
  } catch {
    return null;
  }
  return {
    stagingId,
    batchId: cell("匯入批次"),
    source: cell("來源檔名"),
    rowNumber: Number(cell("原始列號")) || 0,
    raw,
    kind: pendingKindOf(cell("待確認原因")),
    cell,
  };
}

/**
 * 把封存區的一列讀回成候選資料，重新分類用。
 * - 有當初的欄位對應：用原始資料重算程式規則的部分（電話、職稱、產業、備註、舊活動／狀態／日期），
 *   AI 拆出來的結果（Email、主要聯絡方式、窗口、其他管道、聯絡備註）沿用封存區記的值
 * - 沒有（舊版匯入的列）：全部用封存區記的值
 * 停止聯絡只要有一邊是「是」就是「是」。
 */
export function candidateFromStaging(record: StagingRecord, map: SourceMap | null): VendorCandidate {
  const { cell } = record;
  const method = cell("主要聯絡方式");
  const contactMethod = isContactMethod(method) ? method : null;
  const contactInfo = contactMethod && contactMethod !== "Email" ? cell("主要聯絡資訊") : "";
  const email = cleanEmail(cell("Email")).value;
  const recorded = {
    email,
    contactMethod,
    contactInfo,
    contactPerson: cell("聯絡窗口"),
    otherChannels: cell("其他聯絡管道"),
    contactNote: cell("聯絡備註"),
  };
  const stopRecorded = cell("廠商停止聯絡") === "是";
  const base = { id: record.stagingId, rowNumber: record.rowNumber, source: record.source, raw: record.raw, stagingId: record.stagingId };

  if (map) {
    const targets = Object.fromEntries(map.keys.map((key, i) => [key, map.targets[i]]));
    const washed = washVendorRow(base, targets, null);
    return {
      ...washed,
      ...recorded,
      vendorName: washed.vendorName ?? (cell("廠商名稱") || null),
      stopContact: washed.stopContact || stopRecorded,
    };
  }

  const statusLabel = cell("聯絡狀態候選");
  const dateIso = cell("聯絡日期");
  return {
    ...base,
    ...recorded,
    vendorName: cell("廠商名稱") || null,
    phone: contactMethod === "電話" ? contactInfo : "",
    title: "",
    industry: "",
    notes: "",
    legacy: {
      event: cell("舊活動標籤"),
      status: statusRawFromLabel(statusLabel),
      date: dateIso ? cleanDate(dateIso).iso : null,
      dateRaw: dateIso,
    },
    stopContact: stopRecorded,
  };
}
