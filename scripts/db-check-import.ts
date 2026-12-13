// 匯入批次（import_batch）的資料庫檢查，由 scripts/db-check.ts 執行。
// 全部在共用交易裡跑，最後整個取消，不會留下資料。

import { randomUUID } from "node:crypto";

import { sql, type Transaction } from "kysely";

import type { Database } from "../lib/db/index.ts";
import { BatchStoreError, dbBatchStore, type BatchReservation } from "../lib/import/batch-store.ts";
import { ProvisioningStoreError } from "../lib/provisioning/store.ts";
import { addPerson, CheckFailed, type Case, type Reject } from "./db-check-provisioning.ts";

type Trx = Transaction<Database>;
const check = (constraint: string): Reject => ({ reject: "23514", constraint });
const BATCH = "IMP-20261204-153000";

/** 社團綁定一份試算表，回傳 ID */
async function bindSheet(t: Trx, clubId: string): Promise<string> {
  const id = `check-sheet-${randomUUID()}`;
  await t.updateTable("club").set({ spreadsheet_id: id }).where("id", "=", clubId).execute();
  return id;
}

async function leadStore(t: Trx, clubId: string) {
  return dbBatchStore(t, await addPerson(t, clubId), clubId);
}

function expectStatus(result: BatchReservation, status: BatchReservation["status"]) {
  if (result.status !== status) throw new CheckFailed(`應該是 ${status}，卻是 ${result.status}`);
}

async function reserve(t: Trx, clubId: string, batchId = BATCH) {
  const sheet = await bindSheet(t, clubId);
  const store = await leadStore(t, clubId);
  const result = await store.reserve({ batchId, spreadsheetId: sheet, rowCount: 3 });
  if (result.status !== "reserved") throw new CheckFailed(`應該拿到 reserved，卻是 ${result.status}`);
  return { store, id: result.id, sheet };
}

async function expectError(run: () => Promise<unknown>, code: string) {
  try {
    await run();
  } catch (error) {
    if ((error instanceof BatchStoreError || error instanceof ProvisioningStoreError) && error.code === code) return;
    throw new CheckFailed(`應該是 ${code}，卻得到其他錯誤`);
  }
  throw new CheckFailed(`沒有擋下（應該是 ${code}）`);
}

const row = (t: Trx, id: string) => t.selectFrom("import_batch").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

export const IMPORT_CASES: Case[] = [
  {
    name: "匯入｜正常：登記 → 一步步寫 → 完成",
    expect: "accept",
    run: async (t, c) => {
      const { store, id } = await reserve(t, c);
      for (const step of ["events", "vendors_create", "vendors_update", "records", "staging"] as const) await store.advance(id, step);
      await store.complete(id);
      const done = await row(t, id);
      if (done.status !== "completed" || done.step !== "staging" || !done.completed_at) throw new CheckFailed("沒有標成完成");
    },
  },
  {
    name: "匯入｜同一批完成後再送：already_done，不會再登記",
    expect: "accept",
    run: async (t, c) => {
      const { store, id, sheet } = await reserve(t, c);
      for (const step of ["events", "vendors_create", "vendors_update", "records", "staging"] as const) await store.advance(id, step);
      await store.complete(id);
      expectStatus(await store.reserve({ batchId: BATCH, spreadsheetId: sheet, rowCount: 3 }), "already_done");
    },
  },
  {
    name: "匯入｜同社團有一批寫入中或等核對：別批 busy",
    expect: "accept",
    run: async (t, c) => {
      const { store, id, sheet } = await reserve(t, c);
      expectStatus(await store.reserve({ batchId: "IMP-20261204-160000", spreadsheetId: sheet, rowCount: 1 }), "busy");
      await store.markNeedsReview(id, "write_failed_records");
      const again = await store.reserve({ batchId: "IMP-20261204-160000", spreadsheetId: sheet, rowCount: 1 });
      if (again.status !== "busy" || again.batchStatus !== "needs_review") throw new CheckFailed("等核對時應該擋下");
    },
  },
  {
    name: "匯入｜社團綁定的試算表跟要寫的不同：sheet_changed",
    expect: "accept",
    run: async (t, c) => {
      await bindSheet(t, c);
      const store = await leadStore(t, c);
      expectStatus(await store.reserve({ batchId: BATCH, spreadsheetId: "another-sheet", rowCount: 1 }), "sheet_changed");
    },
  },
  {
    name: "匯入｜不是公關長（組員、Email 未驗證）：拒絕",
    expect: "accept",
    run: async (t, c) => {
      const sheet = await bindSheet(t, c);
      for (const options of [{ role: "member" as const }, { verified: false }]) {
        const store = dbBatchStore(t, await addPerson(t, c, options), c);
        await expectError(() => store.reserve({ batchId: BATCH, spreadsheetId: sheet, rowCount: 1 }), "forbidden");
      }
    },
  },
  {
    name: "匯入｜等核對後不能再前進或完成",
    expect: "accept",
    run: async (t, c) => {
      const { store, id } = await reserve(t, c);
      await store.markNeedsReview(id, "write_failed_events");
      await expectError(() => store.advance(id, "events"), "operation_mismatch");
      await expectError(() => store.complete(id), "operation_mismatch");
    },
  },
  {
    name: "匯入｜拒絕：超過 500 列",
    expect: "accept",
    run: async (t, c) => {
      const sheet = await bindSheet(t, c);
      const store = await leadStore(t, c);
      await expectError(() => store.reserve({ batchId: BATCH, spreadsheetId: sheet, rowCount: 501 }), "invalid_input");
    },
  },
  {
    name: "匯入｜規則：直接新增超過 500 列",
    expect: check("import_batch_row_count_range"),
    run: async (t, c) => {
      const sheet = await bindSheet(t, c);
      await t.insertInto("import_batch").values({ club_id: c, batch_id: BATCH, spreadsheet_id: sheet, row_count: 501, requested_by: "x" }).execute();
    },
  },
  {
    name: "匯入｜規則：直接新增「已完成」",
    expect: check("import_batch_insert_state"),
    run: async (t, c) => {
      const sheet = await bindSheet(t, c);
      await t.insertInto("import_batch").values({ club_id: c, batch_id: BATCH, spreadsheet_id: sheet, row_count: 1, requested_by: "x",
        status: "completed", step: "staging", completed_at: new Date() }).execute();
    },
  },
  {
    name: "匯入｜規則：寫進不是社團綁定的試算表",
    expect: check("import_batch_binding_matches"),
    run: async (t, c) => {
      await bindSheet(t, c);
      await t.insertInto("import_batch").values({ club_id: c, batch_id: BATCH, spreadsheet_id: "other-sheet", row_count: 1, requested_by: "x" }).execute();
    },
  },
  {
    name: "匯入｜規則：同社團兩批同時寫入中",
    expect: { reject: "23505" },
    run: async (t, c) => {
      const sheet = await bindSheet(t, c);
      for (const batchId of [BATCH, "IMP-20261204-160000"]) {
        await t.insertInto("import_batch").values({ club_id: c, batch_id: batchId, spreadsheet_id: sheet, row_count: 1, requested_by: "x" }).execute();
      }
    },
  },
  {
    name: "匯入｜規則：步驟倒退",
    expect: check("import_batch_step_change"),
    run: async (t, c) => {
      const { store, id } = await reserve(t, c);
      await store.advance(id, "records");
      await t.updateTable("import_batch").set({ step: "events" }).where("id", "=", id).execute();
    },
  },
  {
    name: "匯入｜規則：還沒寫完⑤就標成完成",
    expect: check("import_batch_completed_all_written"),
    run: async (t, c) => {
      const { id } = await reserve(t, c);
      await t.updateTable("import_batch").set({ status: "completed", completed_at: new Date() }).where("id", "=", id).execute();
    },
  },
  {
    name: "匯入｜規則：完成後不能再改",
    expect: check("import_batch_finished"),
    run: async (t, c) => {
      const { store, id } = await reserve(t, c);
      for (const step of ["events", "vendors_create", "vendors_update", "records", "staging"] as const) await store.advance(id, step);
      await store.complete(id);
      await t.updateTable("import_batch").set({ review_reason: "x" }).where("id", "=", id).execute();
    },
  },
  {
    name: "匯入｜規則：寫入中不到 10 分鐘就解除",
    expect: check("import_batch_wait"),
    run: async (t, c) => {
      const { id } = await reserve(t, c);
      await t.updateTable("import_batch").set({ status: "released", resolution_note: "test", resolved_by: "dev", resolved_at: new Date() })
        .where("id", "=", id).execute();
    },
  },
  {
    name: "匯入｜規則：解除缺說明",
    expect: check("import_batch_resolution_complete"),
    run: async (t, c) => {
      const { store, id } = await reserve(t, c);
      await store.markNeedsReview(id, "write_failed_events");
      await t.updateTable("import_batch").set({ status: "released", resolved_by: "dev", resolved_at: new Date() }).where("id", "=", id).execute();
    },
  },
  {
    name: "匯入｜等核對經開發者解除後：同社團可以匯入新的一批",
    expect: "accept",
    run: async (t, c) => {
      const { store, id, sheet } = await reserve(t, c);
      await store.markNeedsReview(id, "write_failed_events");
      await t.updateTable("import_batch").set({ status: "released", resolution_note: "已核對試算表", resolved_by: "dev", resolved_at: new Date() })
        .where("id", "=", id).execute();
      expectStatus(await store.reserve({ batchId: "IMP-20261204-170000", spreadsheetId: sheet, rowCount: 1 }), "reserved");
    },
  },
  {
    name: "匯入｜規則：不能直接刪除",
    expect: { reject: "23001" },
    run: async (t, c) => {
      const { id } = await reserve(t, c);
      await sql`delete from import_batch where id = ${id}`.execute(t);
    },
  },
];
