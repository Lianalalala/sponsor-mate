// 匯入紀錄（M5）：/import「紀錄」分頁、重新整理後的「寫入中／待核對」提示。只能在伺服器端 import（讀資料庫）。
// 純函式（sourceNameOf、resultCountsOf、historyRowOf、activeNoticeOf）另外有測試。
//
// - 只存檔名，不存檔案內容；結果只有數字
// - 舊批次沒有檔名和結果數字：畫面顯示「—」

import type { Kysely } from "kysely";

import type { Database, ImportBatchKind, ImportBatchStatus } from "../db/index.ts";
import type { SourceMap } from "./column-map.ts";
import type { ImportSummary } from "./vendor-plan.ts";

/** 檔名欄位的上限（資料庫 check 是 300） */
const MAX_SOURCE_NAME = 300;

/** 這批來自哪些檔案：「歷屆廠商.xlsx｜工作表1」只取「歷屆廠商.xlsx」，重複的只留一個，用「、」接 */
export function sourceNameOf(sources: readonly Pick<SourceMap, "source">[]): string | null {
  const names = [...new Set(sources.map((s) => s.source.split("｜")[0].trim()).filter(Boolean))];
  if (names.length === 0) return null;
  const joined = names.join("、");
  return joined.length <= MAX_SOURCE_NAME ? joined : `${joined.slice(0, MAX_SOURCE_NAME - 1)}…`;
}

/** 存進 import_batch.result_counts 的數字（沒有任何廠商資料） */
export interface ImportResultCounts {
  totalRows: number;
  vendorsCreated: number;
  vendorsUpdated: number;
  /** 留在舊資料封存區待處理的列：疑似重複＋整理失敗＋缺廠商名稱 */
  archivedRows: number;
}

export function resultCountsOf(summary: ImportSummary): ImportResultCounts {
  return {
    totalRows: summary.totalRows,
    vendorsCreated: summary.vendorsCreated,
    vendorsUpdated: summary.vendorsUpdated,
    archivedRows: summary.duplicateRows + summary.failedRows + summary.noNameRows,
  };
}

function readCounts(value: unknown): ImportResultCounts | null {
  const parsed = typeof value === "string" ? safeParse(value) : value;
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  const keys = ["totalRows", "vendorsCreated", "vendorsUpdated", "archivedRows"] as const;
  if (!keys.every((k) => Number.isSafeInteger(record[k]) && (record[k] as number) >= 0)) return null;
  return Object.fromEntries(keys.map((k) => [k, record[k]])) as unknown as ImportResultCounts;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface ImportHistoryRecord {
  batchId: string;
  kind: ImportBatchKind;
  status: ImportBatchStatus;
  rowCount: number;
  createdAt: Date;
  sourceName: string | null;
  resultCounts: unknown;
  requesterName: string | null;
}

export type HistoryStatus = "import_done" | "import_review" | "import_released" | "import_running";

/** 紀錄分頁的一列（都是要顯示的文字；沒有就是「—」） */
export interface ImportHistoryRow {
  batchId: string;
  createdAt: string;
  source: string;
  requester: string;
  rows: string;
  created: string;
  archived: string;
  status: HistoryStatus;
}

const DASH = "—";

const STATUS_OF: Record<ImportBatchStatus, HistoryStatus> = {
  completed: "import_done",
  needs_review: "import_review",
  released: "import_released",
  in_progress: "import_running",
};

/** 台北時間 2026/12/16 14:05 */
export function formatTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`;
}

export function historyRowOf(record: ImportHistoryRecord): ImportHistoryRow {
  const counts = readCounts(record.resultCounts);
  return {
    batchId: record.batchId,
    createdAt: formatTime(record.createdAt),
    source: record.sourceName ?? (record.kind === "staging" ? "舊資料封存區（補寫）" : DASH),
    requester: record.requesterName?.trim() || DASH,
    rows: String(record.rowCount),
    created: counts ? String(counts.vendorsCreated) : DASH,
    archived: counts ? String(counts.archivedRows) : DASH,
    status: STATUS_OF[record.status],
  };
}

export interface ActiveBatch {
  status: "in_progress" | "needs_review";
  createdAt: Date;
}

/** 重新整理或回到 /import 時：有寫入中／待核對的批次就提醒，不能讓人以為沒事又重送（規則同 BatchStore） */
export function activeNoticeOf(active: ActiveBatch | null): { title: string; body: string } | null {
  if (!active) return null;
  if (active.status === "in_progress") {
    return {
      title: `有一批匯入正在寫入中（${formatTime(active.createdAt)} 開始）`,
      body: "請等它完成後重新整理這一頁。在那之前不能再匯入，也請不要重新上傳同一份檔案。超過 10 分鐘還沒完成，請聯絡專案開發者核對。",
    };
  }
  return {
    title: "上一批匯入需要核對",
    body: "資料可能還沒寫入或只寫入一部分。核對完成前不能再匯入，請不要重新上傳同一份檔案，並聯絡專案開發者核對。",
  };
}

const HISTORY_LIMIT = 50;

/** 這個社團最近的匯入批次（新到舊）；clubId 由伺服器從已驗證的 session 取得 */
export async function listImportHistory(db: Kysely<Database>, clubId: string): Promise<ImportHistoryRow[]> {
  const rows = await db
    .selectFrom("import_batch")
    .leftJoin("user_profile", "user_profile.user_id", "import_batch.requested_by")
    .select([
      "import_batch.batch_id",
      "import_batch.kind",
      "import_batch.status",
      "import_batch.row_count",
      "import_batch.created_at",
      "import_batch.source_name",
      "import_batch.result_counts",
      "user_profile.display_name",
    ])
    .where("import_batch.club_id", "=", clubId)
    .orderBy("import_batch.created_at", "desc")
    .limit(HISTORY_LIMIT)
    .execute();
  return rows.map((row) =>
    historyRowOf({
      batchId: row.batch_id,
      kind: row.kind,
      status: row.status,
      rowCount: row.row_count,
      createdAt: row.created_at,
      sourceName: row.source_name,
      resultCounts: row.result_counts,
      requesterName: row.display_name,
    }),
  );
}

/** 這個社團還沒結束（寫入中或等核對）的批次；同一社團最多一批（資料庫 unique index） */
export async function activeImportBatch(db: Kysely<Database>, clubId: string): Promise<ActiveBatch | null> {
  const row = await db
    .selectFrom("import_batch")
    .select(["status", "created_at"])
    .where("club_id", "=", clubId)
    .where("status", "in", ["in_progress", "needs_review"])
    .executeTakeFirst();
  return row ? { status: row.status as ActiveBatch["status"], createdAt: row.created_at } : null;
}
