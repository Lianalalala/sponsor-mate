// 建表作業的資料庫存取（ProvisioningStore 的 Neon 版）。只能在伺服器端 import。
//
// 蘇的 lib/sheets/provisioning.ts 定義了五個方法，這裡用 spreadsheet_provisioning 表實作：
//   readState       讀社團目前的試算表和作業
//   reserve         登記「建表中」；同一社團同時只有一個請求拿得到
//   recordKnownId   記下 Google 給的 ID 和做到哪一步
//   complete        同一個交易裡設定 club.spreadsheet_id 並標成完成
//   markNeedsReview 標成等人核對，不動已完成的作業
//
// 規則：
// - 每個方法都先確認 userId 是這個社團的公關長（Email 已驗證），不是就拒絕
// - 一律鎖住 club 那一列再動作業，順序固定，兩個請求不會互相卡死
// - 寫入對不上（別的社團、別的作業、別的 ID、已解除）一律丟錯，不會假裝成功
// - 錯誤只有固定代碼，不含 token、社團名稱或資料庫原文
//
// 出錯的作業不會自己解除，也不會重試。由開發者用下面的 bindReviewedSpreadsheet、
// releaseProvisioning 核對後處理（公關長先檢查 Drive，12/4 決定）。

import { sql, type Kysely, type Transaction } from "kysely";

import type { Database } from "../db/index.ts";
import type {
  ProvisioningReservation,
  ProvisioningReviewReason,
  ProvisioningStage,
  ProvisioningState,
  ProvisioningStore,
} from "../sheets/provisioning.ts";

export type ProvisioningStoreErrorCode =
  | "invalid_input"
  | "forbidden"
  | "club_not_found"
  | "operation_mismatch"
  | "invalid_state";

const MESSAGES: Record<ProvisioningStoreErrorCode, string> = {
  invalid_input: "建表作業的資料格式不正確",
  forbidden: "只有這個社團的公關長可以建立資料庫",
  club_not_found: "找不到這個社團",
  operation_mismatch: "建表作業對不上，可能已被處理或屬於其他社團",
  invalid_state: "建表作業狀態不正確，請聯絡開發者核對",
};

export class ProvisioningStoreError extends Error {
  readonly code: ProvisioningStoreErrorCode;

  constructor(code: ProvisioningStoreErrorCode) {
    super(MESSAGES[code]);
    this.name = "ProvisioningStoreError";
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SPREADSHEET_ID = /^[A-Za-z0-9_-]+$/;
const STAGES: readonly ProvisioningStage[] = ["create", "initialize", "save"];
const REASONS: readonly ProvisioningReviewReason[] = [
  "unresolved_operation", "reservation_unconfirmed", "invalid_state", "creation_not_attempted",
  "creation_rejected", "creation_unknown", "initialization_failed", "invalid_creation_response",
  "record_id_unconfirmed", "binding_unconfirmed",
];

/** 資料庫用 uuid；格式不對直接拒絕，免得變成資料庫錯誤 */
function uuid(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new ProvisioningStoreError("invalid_input");
  return value;
}

function spreadsheetId(value: unknown): string {
  if (typeof value !== "string" || !SPREADSHEET_ID.test(value)) throw new ProvisioningStoreError("invalid_input");
  return value;
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    throw new ProvisioningStoreError("invalid_input");
  }
  return value;
}

export type Trx = Transaction<Database>;

/**
 * 已在交易裡（例如 db:check）就直接用，否則開一個新交易。
 * snapshot：交易裡的每次查詢都看同一個時間點的資料（只讀時用）
 */
export function inTransaction<T>(db: Kysely<Database>, fn: (trx: Trx) => Promise<T>, snapshot = false): Promise<T> {
  if (db.isTransaction) return fn(db as Trx);
  return (snapshot ? db.transaction().setIsolationLevel("repeatable read") : db.transaction()).execute(fn);
}

/** 鎖住社團那一列；之後的檢查和寫入在交易結束前不會被別的請求插隊 */
export async function lockClub(trx: Trx, clubId: string) {
  return trx
    .selectFrom("club")
    .select(["id", "name", "spreadsheet_id"])
    .where("id", "=", clubId)
    .forUpdate()
    .executeTakeFirst();
}

/** userId 必須是這個社團的公關長，而且登入的 Google Email 已驗證 */
export async function assertPrLead(trx: Trx, userId: string, clubId: string): Promise<void> {
  const found = await sql<{ ok: number }>`
    select 1 as ok from "user" u
    join club_member m on m.email = lower(btrim(u.email))
    where u.id = ${userId} and u."emailVerified" and m.club_id = ${clubId} and m.role = 'pr_lead'
  `.execute(trx);
  if (found.rows.length === 0) throw new ProvisioningStoreError("forbidden");
}

/** 這個社團還沒解除的作業（最多一筆，資料庫保證） */
function activeOperation(trx: Trx, clubId: string) {
  return trx
    .selectFrom("spreadsheet_provisioning")
    .select(["id", "status", "spreadsheet_id", "stage"])
    .where("club_id", "=", clubId)
    .where("status", "<>", "released")
    .forUpdate()
    .executeTakeFirst();
}

/**
 * 給蘇的 provisionClubSpreadsheet 使用。
 * userId 必須是後端從已驗證的 Session 取得的 Better Auth user id，不能用前端傳來的值。
 */
export function dbProvisioningStore(db: Kysely<Database>, userId: string): ProvisioningStore {
  const actor = text(userId, 200);

  /** 每個方法的共同開頭：檢查輸入、鎖住社團、確認權限 */
  async function begin(trx: Trx, clubIdInput: unknown) {
    const clubId = uuid(clubIdInput);
    const club = await lockClub(trx, clubId);
    if (!club) throw new ProvisioningStoreError("club_not_found");
    await assertPrLead(trx, actor, clubId);
    return club;
  }

  return {
    async readState(clubIdInput) {
      const clubId = uuid(clubIdInput);
      return inTransaction(db, async (trx): Promise<ProvisioningState | null> => {
        // 讀取不用鎖；社團和作業要讀到同一個時間點，才不會一邊已完成、一邊還沒綁定
        const club = await trx.selectFrom("club").select(["name", "spreadsheet_id"]).where("id", "=", clubId).executeTakeFirst();
        if (!club) return null;
        await assertPrLead(trx, actor, clubId);
        const op = await trx
          .selectFrom("spreadsheet_provisioning")
          .select(["id", "status", "spreadsheet_id"])
          .where("club_id", "=", clubId)
          .where("status", "<>", "released")
          .executeTakeFirst();
        return {
          clubId,
          clubName: club.name,
          spreadsheetId: club.spreadsheet_id,
          operation: op
            ? { operationId: op.id, status: op.status as "in_progress" | "needs_review" | "completed", spreadsheetId: op.spreadsheet_id }
            : null,
        };
      }, true);
    },

    async reserve(clubIdInput) {
      return inTransaction(db, async (trx): Promise<ProvisioningReservation> => {
        const club = await begin(trx, clubIdInput);
        if (club.spreadsheet_id) return { status: "existing", clubId: club.id, spreadsheetId: club.spreadsheet_id };
        const op = await activeOperation(trx, club.id);
        if (op) {
          // 作業完成了，社團卻沒有綁定：資料矛盾，交給人核對
          if (op.status === "completed") throw new ProvisioningStoreError("invalid_state");
          return {
            status: op.status as "in_progress" | "needs_review",
            clubId: club.id,
            operationId: op.id,
            spreadsheetId: op.spreadsheet_id,
          };
        }
        const created = await trx
          .insertInto("spreadsheet_provisioning")
          .values({ club_id: club.id, requested_by: actor })
          .returning("id")
          .executeTakeFirstOrThrow();
        return { status: "reserved", clubId: club.id, clubName: club.name, operationId: created.id };
      });
    },

    async recordKnownId(clubIdInput, operationIdInput, spreadsheetIdInput, stageInput) {
      const operationId = uuid(operationIdInput);
      const id = spreadsheetId(spreadsheetIdInput);
      if (!STAGES.includes(stageInput)) throw new ProvisioningStoreError("invalid_input");
      await inTransaction(db, async (trx) => {
        const club = await begin(trx, clubIdInput);
        // 只更新同社團、同作業、還沒結束、還沒記過別的 ID 的那一列
        const updated = await trx
          .updateTable("spreadsheet_provisioning")
          .set({ spreadsheet_id: id, stage: stageInput })
          .where("id", "=", operationId)
          .where("club_id", "=", club.id)
          .where("status", "in", ["in_progress", "needs_review"])
          .where((eb) => eb.or([eb("spreadsheet_id", "is", null), eb("spreadsheet_id", "=", id)]))
          .returning("id")
          .executeTakeFirst();
        if (!updated) throw new ProvisioningStoreError("operation_mismatch");
      });
    },

    async complete(clubIdInput, operationIdInput, spreadsheetIdInput) {
      const operationId = uuid(operationIdInput);
      const id = spreadsheetId(spreadsheetIdInput);
      await inTransaction(db, async (trx) => {
        const club = await begin(trx, clubIdInput);
        const op = await activeOperation(trx, club.id);
        if (!op || op.id !== operationId || op.spreadsheet_id !== id) {
          throw new ProvisioningStoreError("operation_mismatch");
        }
        // 同一個作業、同一份已經完成：再確認一次也算成功
        if (op.status === "completed" && club.spreadsheet_id === id) return;
        // 只有建好、初始化完成（stage = save）的進行中作業才能完成；等人核對的要由開發者處理
        if (op.status !== "in_progress" || op.stage !== "save" || club.spreadsheet_id !== null) {
          throw new ProvisioningStoreError("invalid_state");
        }
        await bindClub(trx, club.id, operationId, id, {});
      });
    },

    async markNeedsReview(clubIdInput, operationIdInput, reason) {
      const operationId = uuid(operationIdInput);
      if (!REASONS.includes(reason)) throw new ProvisioningStoreError("invalid_input");
      await inTransaction(db, async (trx) => {
        const club = await begin(trx, clubIdInput);
        const op = await activeOperation(trx, club.id);
        if (!op || op.id !== operationId) throw new ProvisioningStoreError("operation_mismatch");
        // 已經在等人核對：保留第一次的原因
        if (op.status === "needs_review") return;
        // 已完成的不能降級
        if (op.status !== "in_progress") throw new ProvisioningStoreError("invalid_state");
        await trx
          .updateTable("spreadsheet_provisioning")
          .set({ status: "needs_review", review_reason: reason })
          .where("id", "=", operationId)
          .execute();
      });
    },
  };
}

/** 設定社團的試算表，再把作業標成完成（資料庫會檢查兩者是同一份） */
async function bindClub(
  trx: Trx,
  clubId: string,
  operationId: string,
  id: string,
  resolution: Partial<Pick<Database["spreadsheet_provisioning"], "resolution" | "resolution_evidence" | "resolution_note" | "resolved_by">>,
) {
  await trx.updateTable("club").set({ spreadsheet_id: id }).where("id", "=", clubId).where("spreadsheet_id", "is", null).execute();
  await trx
    .updateTable("spreadsheet_provisioning")
    .set({
      status: "completed",
      completed_at: sql<Date>`now()`,
      ...resolution,
      ...(resolution.resolution ? { resolved_at: sql<Date>`now()` } : {}),
    })
    .where("id", "=", operationId)
    .execute();
}

// ───────────────────────── 開發者核對 ─────────────────────────
// 只給開發者在本機用（要有資料庫連線）；沒有網頁入口。
// 公關長先檢查社團 Drive，開發者核對社團、作業、試算表 ID、做到哪一步後才呼叫。
// 資料庫會再檢查一次：從「建表中」直接處理，或「等過仍查不到」，都要建立滿 10 分鐘。

export interface ResolveBase {
  clubId: string;
  operationId: string;
  /** 處理的開發者（名字或 Email），寫進紀錄 */
  resolvedBy: string;
  /** 核對了什麼、為什麼這樣處理（最多 500 字，不要放 token） */
  note: string;
}

async function resolvable(trx: Trx, input: ResolveBase) {
  const clubId = uuid(input.clubId);
  const operationId = uuid(input.operationId);
  text(input.resolvedBy, 200);
  text(input.note, 500);
  const club = await lockClub(trx, clubId);
  if (!club) throw new ProvisioningStoreError("club_not_found");
  const op = await activeOperation(trx, clubId);
  if (!op || op.id !== operationId) throw new ProvisioningStoreError("operation_mismatch");
  if (op.status !== "in_progress" && op.status !== "needs_review") throw new ProvisioningStoreError("invalid_state");
  return { club, op };
}

/**
 * 試算表其實已經完整建好（stage = save），只是沒綁定成功：確認後直接使用這一份。
 * spreadsheetId 必須跟作業記下的一樣。
 */
export async function bindReviewedSpreadsheet(
  db: Kysely<Database>,
  input: ResolveBase & { spreadsheetId: string },
): Promise<void> {
  const id = spreadsheetId(input.spreadsheetId);
  await inTransaction(db, async (trx) => {
    const { club, op } = await resolvable(trx, input);
    if (op.spreadsheet_id !== id || op.stage !== "save" || club.spreadsheet_id !== null) {
      throw new ProvisioningStoreError("invalid_state");
    }
    await bindClub(trx, club.id, op.id, id, {
      resolution: "bound",
      resolution_evidence: "file_complete",
      resolution_note: input.note,
      resolved_by: input.resolvedBy,
    });
  });
}

export type ReleaseEvidence =
  /** 已在 Drive 刪掉這一份半成品，並確認刪除成功 */
  { evidence: "file_deleted"; spreadsheetId: string };

/**
 * 解除作業，讓社團可以重新建表。解除後原本那次建表就算回來也不能完成。
 * - 只接受 file_deleted：作業記下的 ID 必須是刪掉的那一份；沒記下就把它記上
 *
 * S07（12/11）：拿掉 not_found_after_wait。「等 10 分鐘還查不到」只是呼叫者的說法，
 * 沒辦法證明原本的建表請求已經結束、Drive 也真的沒有那份檔案，解除後可能重複建表。
 * 不知道 ID 的作業一律停在 needs_review，由開發者在社團 Drive 找到那一份檔案，
 * 再用 file_deleted（刪掉後解除）或 bindReviewedSpreadsheet（確認完整就使用）處理。
 * 資料表的 check constraint 仍允許 not_found_after_wait（已套用的 migration 不改），
 * 但這個函式不會再寫入它。
 */
export async function releaseProvisioning(db: Kysely<Database>, input: ResolveBase & ReleaseEvidence): Promise<void> {
  // 從 JavaScript 呼叫時型別擋不住，執行時再擋一次（包含舊的 not_found_after_wait）
  if ((input as { evidence: unknown }).evidence !== "file_deleted") {
    throw new ProvisioningStoreError("invalid_input");
  }
  const deletedId = spreadsheetId(input.spreadsheetId);
  await inTransaction(db, async (trx) => {
    const { op } = await resolvable(trx, input);
    if (op.spreadsheet_id !== null && op.spreadsheet_id !== deletedId) {
      throw new ProvisioningStoreError("invalid_state");
    }
    await trx
      .updateTable("spreadsheet_provisioning")
      .set({
        status: "released",
        // 半成品的 ID 原本沒記下時，連同階段一起補上，留作紀錄
        ...(op.spreadsheet_id === null ? { spreadsheet_id: deletedId, stage: "create" as const } : {}),
        resolution: "released",
        resolution_evidence: input.evidence,
        resolution_note: input.note,
        resolved_by: input.resolvedBy,
        resolved_at: sql<Date>`now()`,
      })
      .where("id", "=", op.id)
      .execute();
  });
}
