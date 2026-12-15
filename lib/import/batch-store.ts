// 匯入批次紀錄（import_batch）的資料庫存取。只能在伺服器端 import。
//
// 規則（資料庫的 check／trigger 也會再擋一次）：
// - 每個方法都先鎖住社團、確認 userId 是這個社團的公關長（Email 已驗證）
// - 同一社團同時只能有一批寫入中或等核對；同一批（批次編號）只能寫一次
// - 步驟只能往前；完成要⑤也寫好；出錯就標等核對，不會自己解除或重來
// - 錯誤只有固定代碼，不含 token、試算表內容或資料庫原文

import type { Kysely, Updateable } from "kysely";

import type { Database, ImportBatchKind, ImportBatchStep } from "../db/index.ts";
import { assertPrLead, inTransaction, lockClub, type Trx } from "../provisioning/store.ts";
import type { ImportResultCounts } from "./history.ts";

export type BatchReservation =
  | { status: "reserved"; id: string }
  /** 這一批之前已經完整寫入 */
  | { status: "already_done" }
  /** 這個社團有別批（或這批）還在寫入中／等核對 */
  | { status: "busy"; batchId: string; batchStatus: "in_progress" | "needs_review" }
  /** 社團綁定的試算表跟這次要寫的不一樣（例如中間被換掉） */
  | { status: "sheet_changed" };

/**
 * 「核對這一批」解除批次時記下的固定代碼（resolution_note；GOAL-FIX F1，12/16 決策）：
 * - verified_nothing_written  重新讀表，這批一列都沒寫進去
 * - verified_all_written      重新讀表，這批全部寫進去了（資料庫規則不允許「等核對 → 完成」，所以用解除＋這個代碼，畫面顯示成完成）
 * - verified_partial_kept     只寫進一部分，公關長選「保留現狀並解除」
 * - verified_partial_resume   只寫進一部分，公關長選「補寫剩下的」：之後上傳同一份檔案時跳過這批已寫入的同名廠商
 */
export const RESOLUTION_NOTES = [
  "verified_nothing_written",
  "verified_all_written",
  "verified_partial_kept",
  "verified_partial_resume",
] as const;
export type ResolutionNote = (typeof RESOLUTION_NOTES)[number];

/** 這個社團還沒結束（寫入中或等核對）的批次 */
export interface ActiveBatchRecord {
  id: string;
  batchId: string;
  kind: ImportBatchKind;
  status: "in_progress" | "needs_review";
  step: ImportBatchStep;
  rowCount: number;
  createdAt: Date;
}

export interface BatchStore {
  /** 某些批次記的欄位對應（重新整理「整理失敗」的列用）；批次編號 → SourceMap[] */
  mappingsOf(batchIds: string[]): Promise<Record<string, unknown>>;
  reserve(input: ReserveInput): Promise<BatchReservation>;
  advance(id: string, step: ImportBatchStep): Promise<void>;
  /** counts：完成時的結果數字（只有數字，存進 result_counts；M5） */
  complete(id: string, counts?: ImportResultCounts): Promise<void>;
  markNeedsReview(id: string, reason: string): Promise<void>;
  /** 這個社團寫入中／等核對的批次（最多一批） */
  active(): Promise<ActiveBatchRecord | null>;
  /** 核對後解除：記下固定代碼、誰、何時。只解除這個社團還沒結束的這一批，對不上就丟錯 */
  resolve(id: string, note: ResolutionNote): Promise<void>;
  /** 「補寫剩下的」：這一批是不是已經用 verified_partial_resume 解除 */
  isResumable(batchId: string): Promise<boolean>;
}

export interface ReserveInput {
  batchId: string;
  spreadsheetId: string;
  rowCount: number;
  /** 預設 upload；從舊資料封存區補寫是 staging（D-041） */
  kind?: ImportBatchKind;
  /** 上傳時每個來源的欄位對應（只有欄位名稱和去處） */
  columnMapping?: unknown;
  /** 來自哪些檔案（只有檔名，不存內容；M5） */
  sourceName?: string | null;
}

const MAX_MAPPING_BYTES = 60000;

export class BatchStoreError extends Error {
  readonly code: "invalid_input" | "operation_mismatch";
  constructor(code: BatchStoreError["code"]) {
    super(code === "invalid_input" ? "匯入批次的資料格式不正確" : "匯入批次對不上，可能已被處理");
    this.name = "BatchStoreError";
    this.code = code;
  }
}

const BATCH_ID = /^IMP-[0-9]{8}-[0-9]{6}$/;
const SHEET_ID = /^[A-Za-z0-9_-]+$/;
const REASON = /^[a-z_]{1,64}$/;

/** clubId、userId 由伺服器從已驗證的 session 取得，不採用前端資料 */
export function dbBatchStore(db: Kysely<Database>, userId: string, clubId: string): BatchStore {
  async function begin(trx: Trx) {
    const club = await lockClub(trx, clubId);
    if (!club) throw new BatchStoreError("operation_mismatch");
    await assertPrLead(trx, userId, clubId);
    return club;
  }

  /** 只更新這個社團、還在寫入中的這一批；對不上就丟錯，不會假裝成功 */
  async function updateActive(id: string, set: Updateable<Database["import_batch"]>) {
    await inTransaction(db, async (trx) => {
      await begin(trx);
      const updated = await trx
        .updateTable("import_batch")
        .set(set)
        .where("id", "=", id)
        .where("club_id", "=", clubId)
        .where("status", "=", "in_progress")
        .executeTakeFirst();
      if (Number(updated.numUpdatedRows) !== 1) throw new BatchStoreError("operation_mismatch");
    });
  }

  return {
    async reserve({ batchId, spreadsheetId, rowCount, kind = "upload", columnMapping = null, sourceName = null }) {
      const mappingJson = columnMapping === null ? null : JSON.stringify(columnMapping);
      if (!BATCH_ID.test(batchId) || !SHEET_ID.test(spreadsheetId) ||
        !Number.isInteger(rowCount) || rowCount < 1 || rowCount > 500 ||
        (kind !== "upload" && kind !== "staging") ||
        (kind === "upload" && mappingJson === null) ||
        (mappingJson !== null && (!Array.isArray(columnMapping) || mappingJson.length > MAX_MAPPING_BYTES)) ||
        (sourceName !== null && (typeof sourceName !== "string" || sourceName.trim() === "" || sourceName.length > 300))) {
        throw new BatchStoreError("invalid_input");
      }
      return inTransaction(db, async (trx): Promise<BatchReservation> => {
        const club = await begin(trx);
        if (club.spreadsheet_id !== spreadsheetId) return { status: "sheet_changed" };
        const same = await trx
          .selectFrom("import_batch")
          .select("status")
          .where("club_id", "=", clubId)
          .where("batch_id", "=", batchId)
          .executeTakeFirst();
        if (same?.status === "completed") return { status: "already_done" };
        const active = await trx
          .selectFrom("import_batch")
          .select(["batch_id", "status"])
          .where("club_id", "=", clubId)
          .where("status", "in", ["in_progress", "needs_review"])
          .executeTakeFirst();
        if (active) {
          return { status: "busy", batchId: active.batch_id, batchStatus: active.status as "in_progress" | "needs_review" };
        }
        // 同一批之前被解除過：批次編號不能重用，請公關長重新整理產生新批次
        if (same) return { status: "busy", batchId, batchStatus: "needs_review" };
        const created = await trx
          .insertInto("import_batch")
          .values({
            club_id: clubId, batch_id: batchId, spreadsheet_id: spreadsheetId, row_count: rowCount, requested_by: userId,
            kind, column_mapping: mappingJson, source_name: sourceName,
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        return { status: "reserved", id: created.id };
      });
    },

    async mappingsOf(batchIds) {
      const ids = [...new Set(batchIds)].filter((id) => BATCH_ID.test(id));
      if (ids.length === 0) return {};
      const rows = await db
        .selectFrom("import_batch")
        .select(["batch_id", "column_mapping"])
        .where("club_id", "=", clubId)
        .where("batch_id", "in", ids)
        .where("column_mapping", "is not", null)
        .execute();
      return Object.fromEntries(rows.map((row) => [row.batch_id, row.column_mapping]));
    },

    advance: (id, step) => updateActive(id, { step }),

    complete: (id, counts) => {
      if (counts !== undefined && !Object.values(counts).every((n) => Number.isSafeInteger(n) && n >= 0)) {
        throw new BatchStoreError("invalid_input");
      }
      return updateActive(id, {
        status: "completed",
        completed_at: new Date(),
        ...(counts ? { result_counts: JSON.stringify(counts) } : {}),
      });
    },

    async markNeedsReview(id, reason) {
      if (!REASON.test(reason)) throw new BatchStoreError("invalid_input");
      await updateActive(id, { status: "needs_review", review_reason: reason });
    },

    async active() {
      const row = await db
        .selectFrom("import_batch")
        .select(["id", "batch_id", "kind", "status", "step", "row_count", "created_at"])
        .where("club_id", "=", clubId)
        .where("status", "in", ["in_progress", "needs_review"])
        .executeTakeFirst();
      return row
        ? {
          id: row.id, batchId: row.batch_id, kind: row.kind, status: row.status as ActiveBatchRecord["status"],
          step: row.step, rowCount: row.row_count, createdAt: row.created_at,
        }
        : null;
    },

    async resolve(id, note) {
      if (!(RESOLUTION_NOTES as readonly string[]).includes(note)) throw new BatchStoreError("invalid_input");
      await inTransaction(db, async (trx) => {
        await begin(trx);
        const updated = await trx
          .updateTable("import_batch")
          .set({ status: "released", resolution_note: note, resolved_by: userId, resolved_at: new Date() })
          .where("id", "=", id)
          .where("club_id", "=", clubId)
          .where("status", "in", ["in_progress", "needs_review"])
          .executeTakeFirst();
        if (Number(updated.numUpdatedRows) !== 1) throw new BatchStoreError("operation_mismatch");
      });
    },

    async isResumable(batchId) {
      if (!BATCH_ID.test(batchId)) return false;
      const row = await db
        .selectFrom("import_batch")
        .select("id")
        .where("club_id", "=", clubId)
        .where("batch_id", "=", batchId)
        .where("status", "=", "released")
        .where("resolution_note", "=", "verified_partial_resume")
        .where("kind", "=", "upload")
        .executeTakeFirst();
      return Boolean(row);
    },
  };
}
