// 建表作業（spreadsheet_provisioning）的資料庫檢查，由 scripts/db-check.ts 執行。
// CASES：在共用交易裡跑，最後整個取消。
// checkConcurrency：「兩個人同時按」要用兩條真的連線，只能真的寫進去，跑完刪掉。

import { randomUUID } from "node:crypto";

import { sql, type Kysely, type Transaction } from "kysely";

import { createDb, type Database } from "../lib/db/index.ts";
import {
  bindReviewedSpreadsheet,
  dbProvisioningStore,
  ProvisioningStoreError,
  releaseProvisioning,
} from "../lib/provisioning/store.ts";
import { SpreadsheetCreationError } from "../lib/sheets/create-spreadsheet.ts";
import { provisionClubSpreadsheet, type ProvisioningStore } from "../lib/sheets/provisioning.ts";

export type Reject = { reject: string; constraint?: string };
export interface Case {
  name: string;
  expect: "accept" | Reject;
  run: (trx: Transaction<Database>, clubId: string) => Promise<unknown>;
}

/** 檢查項目自己判斷不符合預期時拋出 */
export class CheckFailed extends Error {}

type Trx = Transaction<Database>;
const CHECK = "23514";
const UNIQUE = "23505";
const RESTRICT = "23001";
const check = (constraint: string): Reject => ({ reject: CHECK, constraint });
const sheetId = () => `check-sheet-${randomUUID()}`;

/** 建一個測試用的人（Better Auth user）並加進社團 */
export async function addPerson(
  t: Kysely<Database>, clubId: string,
  options: { role?: "pr_lead" | "member"; verified?: boolean } = {},
): Promise<string> {
  const id = `check-user-${randomUUID()}`;
  const email = `${id}@example.com`;
  await sql`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${id}, 'check', ${email}, ${options.verified ?? true}, now(), now())`.execute(t);
  await t.insertInto("club_member").values({ club_id: clubId, email, role: options.role ?? "pr_lead" }).execute();
  return id;
}

async function leadStore(t: Trx, clubId: string) {
  return dbProvisioningStore(t, await addPerson(t, clubId));
}

async function expectStoreError(run: () => Promise<unknown>, code: string) {
  try {
    await run();
  } catch (error) {
    if (error instanceof ProvisioningStoreError && error.code === code) return;
    throw new CheckFailed(`應該是 ${code}，卻得到 ${error instanceof ProvisioningStoreError ? error.code : "其他錯誤"}`);
  }
  throw new CheckFailed(`沒有擋下（應該是 ${code}）`);
}

async function reserved(store: ProvisioningStore, clubId: string) {
  const r = await store.reserve(clubId);
  if (r.status !== "reserved") throw new CheckFailed(`應該拿到 reserved，卻是 ${r.status}`);
  return r.operationId;
}

async function operation(t: Trx, id: string) {
  return t.selectFrom("spreadsheet_provisioning").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
}

async function clubSheet(t: Trx, clubId: string) {
  return (await t.selectFrom("club").select("spreadsheet_id").where("id", "=", clubId).executeTakeFirstOrThrow()).spreadsheet_id;
}

/** 直接插一筆作業（測試資料庫規則用），可以指定建立時間 */
type OpValues = Partial<{ [K in keyof Database["spreadsheet_provisioning"]]: unknown }>;
async function insertOp(t: Trx, clubId: string, values: OpValues = {}) {
  const row = await t
    .insertInto("spreadsheet_provisioning")
    .values({ club_id: clubId, requested_by: "check", ...values } as never)
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

// 用資料庫的時間算：db:check 整段在一個長交易裡，資料庫的 now() 是交易開始的時間，
// 用電腦現在的時間減 11 分鐘，可能還比交易開始時間晚
const elevenMinutesAgo = () => sql<Date>`now() - interval '11 minutes'`;
const resolveBase = (clubId: string, operationId: string) => ({ clubId, operationId, resolvedBy: "check-dev", note: "db:check 核對" });

/** 假的 Google：記錄有沒有被呼叫 */
function fakeGoogle(result: () => Promise<string>) {
  const calls = { count: 0 };
  return {
    calls,
    createClubSpreadsheet: async () => {
      calls.count++;
      return result();
    },
  };
}

async function runCore(store: ProvisioningStore, clubId: string, create: () => Promise<string>) {
  const google = fakeGoogle(create);
  const result = await provisionClubSpreadsheet({
    getActor: async () => ({ clubId, role: "pr_lead" }),
    getAccessToken: async () => "check-access-token",
    createClubSpreadsheet: google.createClubSpreadsheet,
    store,
  });
  return { result, googleCalls: google.calls.count };
}

export const PROVISIONING_CASES: Case[] = [
  // ── 權限 ──
  {
    name: "建表｜拒絕：組員不能登記建表",
    expect: "accept",
    run: async (t, c) => {
      const store = dbProvisioningStore(t, await addPerson(t, c, { role: "member" }));
      await expectStoreError(() => store.reserve(c), "forbidden");
    },
  },
  {
    name: "建表｜拒絕：Email 沒驗證的公關長",
    expect: "accept",
    run: async (t, c) => {
      const store = dbProvisioningStore(t, await addPerson(t, c, { verified: false }));
      await expectStoreError(() => store.reserve(c), "forbidden");
    },
  },
  {
    name: "建表｜拒絕：別的社團的公關長讀或寫這個社團",
    expect: "accept",
    run: async (t, c) => {
      const other = await t.insertInto("club").values({ name: "檢查用社團（建表 B）" }).returning("id").executeTakeFirstOrThrow();
      const store = dbProvisioningStore(t, await addPerson(t, other.id));
      await expectStoreError(() => store.readState(c), "forbidden");
      await expectStoreError(() => store.reserve(c), "forbidden");
    },
  },
  {
    name: "建表｜社團不存在：readState 回 null",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      if ((await store.readState(randomUUID())) !== null) throw new CheckFailed("應該回 null");
    },
  },

  // ── 正常流程 ──
  {
    name: "建表｜登記 → 記下 ID → 完成：社團綁定這一份",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const id = sheetId();
      await store.recordKnownId(c, op, id, "save");
      await store.complete(c, op, id);
      await store.complete(c, op, id); // 再確認一次也算成功
      const state = await store.readState(c);
      if (state?.spreadsheetId !== id || state.operation?.status !== "completed") throw new CheckFailed("沒有綁定");
      const again = await store.reserve(c);
      if (again.status !== "existing") throw new CheckFailed("建好後再按應該回 existing");
    },
  },
  {
    name: "建表｜已經有試算表：直接回 existing，不登記",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      await t.updateTable("club").set({ spreadsheet_id: sheetId() }).where("id", "=", c).execute();
      if ((await store.reserve(c)).status !== "existing") throw new CheckFailed("應該回 existing");
    },
  },
  {
    name: "建表｜建表中再按一次：回同一個作業，不會多登記一筆",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const again = await store.reserve(c);
      if (again.status !== "in_progress" || again.operationId !== op) throw new CheckFailed("應該回同一個建表中作業");
    },
  },

  // ── 寫入對不上 ──
  {
    name: "建表｜拒絕：沒記下 ID 就完成",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      await expectStoreError(() => store.complete(c, op, sheetId()), "operation_mismatch");
    },
  },
  {
    name: "建表｜拒絕：半成品（初始化沒完成）標成完成",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const id = sheetId();
      await store.recordKnownId(c, op, id, "initialize");
      await expectStoreError(() => store.complete(c, op, id), "invalid_state");
    },
  },
  {
    name: "建表｜拒絕：記下 ID 後換成另一個",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      await store.recordKnownId(c, op, sheetId(), "save");
      await expectStoreError(() => store.recordKnownId(c, op, sheetId(), "save"), "operation_mismatch");
    },
  },
  {
    name: "建表｜拒絕：用錯的作業編號寫入",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      await reserved(store, c);
      await expectStoreError(() => store.recordKnownId(c, randomUUID(), sheetId(), "save"), "operation_mismatch");
      await expectStoreError(() => store.markNeedsReview(c, randomUUID(), "creation_unknown"), "operation_mismatch");
    },
  },

  // ── 等人核對 ──
  {
    name: "建表｜等人核對：保留第一次的原因；再按只回 needs_review；不能直接完成",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const id = sheetId();
      await store.recordKnownId(c, op, id, "save");
      await store.markNeedsReview(c, op, "binding_unconfirmed");
      await store.markNeedsReview(c, op, "creation_unknown");
      if ((await operation(t, op)).review_reason !== "binding_unconfirmed") throw new CheckFailed("原因被蓋掉");
      if ((await store.reserve(c)).status !== "needs_review") throw new CheckFailed("應該回 needs_review");
      await expectStoreError(() => store.complete(c, op, id), "invalid_state");
    },
  },
  {
    name: "建表｜拒絕：已完成的作業被標成等人核對",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const id = sheetId();
      await store.recordKnownId(c, op, id, "save");
      await store.complete(c, op, id);
      await expectStoreError(() => store.markNeedsReview(c, op, "binding_unconfirmed"), "invalid_state");
    },
  },

  // ── 接上蘇的流程（假的 Google）──
  {
    name: "流程｜Google 成功：回 ready；再按一次不再叫 Google",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const id = sheetId();
      const first = await runCore(store, c, async () => id);
      if (first.result.status !== "ready" || first.googleCalls !== 1) throw new CheckFailed("第一次應該建好");
      const second = await runCore(store, c, async () => sheetId());
      if (second.result.status !== "ready" || second.googleCalls !== 0) throw new CheckFailed("第二次不該再建");
      if ((await clubSheet(t, c)) !== id) throw new CheckFailed("社團沒有綁定");
    },
  },
  {
    name: "流程｜Google 成功但 Neon 綁定失敗：留著等人核對，再按也不重建",
    expect: "accept",
    run: async (t, c) => {
      const real = await leadStore(t, c);
      const failing: ProvisioningStore = { ...real, complete: async () => { throw new Error("模擬 Neon 寫入失敗"); } };
      const id = sheetId();
      const first = await runCore(failing, c, async () => id);
      if (first.result.status !== "needs_review") throw new CheckFailed(`應該等人核對，卻是 ${first.result.status}`);
      const op = (await real.readState(c))?.operation;
      if (op?.status !== "needs_review" || op.spreadsheetId !== id) throw new CheckFailed("作業和 ID 沒有留著");
      const again = await runCore(real, c, async () => sheetId());
      if (again.googleCalls !== 0 || again.result.status !== "needs_review") throw new CheckFailed("不該重建");
    },
  },
  {
    name: "流程｜Google 結果不明（沒拿到 ID）：留著等人核對，再按也不重建",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const first = await runCore(store, c, async () => {
        throw new SpreadsheetCreationError("request_failed", "unknown", "create");
      });
      if (first.result.status !== "needs_review") throw new CheckFailed(`應該等人核對，卻是 ${first.result.status}`);
      const again = await runCore(store, c, async () => sheetId());
      if (again.googleCalls !== 0) throw new CheckFailed("不該重建");
    },
  },

  // ── 開發者核對 ──
  {
    name: "核對｜刪掉半成品後解除：可以重新登記；舊作業不能再完成",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const id = sheetId();
      await store.recordKnownId(c, op, id, "initialize");
      await store.markNeedsReview(c, op, "initialization_failed");
      await releaseProvisioning(t, { ...resolveBase(c, op), evidence: "file_deleted", spreadsheetId: id });
      const row = await operation(t, op);
      if (row.status !== "released" || row.resolved_by !== "check-dev") throw new CheckFailed("沒有留下核對紀錄");
      const next = await reserved(store, c);
      if (next === op) throw new CheckFailed("應該是新的作業");
      await expectStoreError(() => store.complete(c, op, id), "operation_mismatch");
    },
  },
  {
    name: "核對｜拒絕：刪掉的不是作業記下的那一份",
    expect: "accept",
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      await store.recordKnownId(c, op, sheetId(), "initialize");
      await store.markNeedsReview(c, op, "initialization_failed");
      await expectStoreError(
        () => releaseProvisioning(t, { ...resolveBase(c, op), evidence: "file_deleted", spreadsheetId: sheetId() }),
        "invalid_state",
      );
    },
  },
  {
    // S07（12/11）：「等過仍查不到」不再能解除，不管有沒有已知 ID、等了多久
    name: "核對｜拒絕：有已知 ID 卻說「查不到檔案」",
    expect: "accept",
    run: async (t, c) => {
      const id = sheetId();
      const op = await insertOp(t, c, { status: "needs_review", review_reason: "binding_unconfirmed", spreadsheet_id: id, stage: "save", created_at: elevenMinutesAgo() });
      await expectStoreError(() => releaseProvisioning(t, { ...resolveBase(c, op), evidence: "not_found_after_wait" } as never), "invalid_input");
    },
  },
  {
    name: "核對｜拒絕（S07）：建立滿 10 分鐘、不知道 ID，只說查不到檔案 → 仍停在 needs_review",
    expect: "accept",
    run: async (t, c) => {
      const op = await insertOp(t, c, { status: "needs_review", review_reason: "creation_unknown", created_at: elevenMinutesAgo() });
      await expectStoreError(() => releaseProvisioning(t, { ...resolveBase(c, op), evidence: "not_found_after_wait" } as never), "invalid_input");
      const row = await t.selectFrom("spreadsheet_provisioning").select("status").where("id", "=", op).executeTakeFirstOrThrow();
      if (row.status !== "needs_review") throw new Error(`expected needs_review, got ${row.status}`);
    },
  },
  {
    name: "核對｜拒絕：還在建表中（不到 10 分鐘）就處理",
    expect: check("spreadsheet_provisioning_wait"),
    run: async (t, c) => {
      const store = await leadStore(t, c);
      const op = await reserved(store, c);
      const id = sheetId();
      await store.recordKnownId(c, op, id, "initialize");
      await releaseProvisioning(t, { ...resolveBase(c, op), evidence: "file_deleted", spreadsheetId: id });
    },
  },
  {
    name: "核對｜檔案其實已完整建好：確認後使用這一份",
    expect: "accept",
    run: async (t, c) => {
      const id = sheetId();
      const op = await insertOp(t, c, { status: "needs_review", review_reason: "binding_unconfirmed", spreadsheet_id: id, stage: "save" });
      await bindReviewedSpreadsheet(t, { ...resolveBase(c, op), spreadsheetId: id });
      const row = await operation(t, op);
      if (row.status !== "completed" || row.resolution !== "bound" || (await clubSheet(t, c)) !== id) {
        throw new CheckFailed("沒有綁定或沒留下紀錄");
      }
    },
  },
  {
    name: "核對｜拒絕：半成品被當成完整的來使用",
    expect: "accept",
    run: async (t, c) => {
      const id = sheetId();
      const op = await insertOp(t, c, { status: "needs_review", review_reason: "initialization_failed", spreadsheet_id: id, stage: "initialize" });
      await expectStoreError(() => bindReviewedSpreadsheet(t, { ...resolveBase(c, op), spreadsheetId: id }), "invalid_state");
    },
  },

  // ── 資料庫本身的規則（繞過程式直接改）──
  {
    name: "規則｜拒絕：同一個社團兩筆還沒解除的作業",
    expect: { reject: UNIQUE, constraint: "spreadsheet_provisioning_one_active" },
    run: async (t, c) => {
      await insertOp(t, c);
      await insertOp(t, c);
    },
  },
  {
    name: "規則｜拒絕：兩筆作業記同一份試算表",
    expect: { reject: UNIQUE, constraint: "spreadsheet_provisioning_spreadsheet_id_key" },
    run: async (t, c) => {
      const id = sheetId();
      await insertOp(t, c, { status: "released", spreadsheet_id: id, stage: "create", resolution: "released", resolution_evidence: "file_deleted", resolution_note: "x", resolved_by: "x", resolved_at: new Date() });
      await insertOp(t, c, { spreadsheet_id: id, stage: "create" });
    },
  },
  {
    name: "規則｜拒絕：不認識的狀態",
    expect: check("spreadsheet_provisioning_status_valid"),
    run: (t, c) => insertOp(t, c, { status: "done" as "completed" }),
  },
  {
    name: "規則｜拒絕：有 ID 卻沒有階段",
    expect: check("spreadsheet_provisioning_stage_with_id"),
    run: (t, c) => insertOp(t, c, { spreadsheet_id: sheetId() }),
  },
  {
    name: "規則｜拒絕：等人核對卻沒寫原因",
    expect: check("spreadsheet_provisioning_needs_review_has_reason"),
    run: (t, c) => insertOp(t, c, { status: "needs_review" }),
  },
  {
    name: "規則｜拒絕：解除卻沒有核對紀錄",
    expect: check("spreadsheet_provisioning_resolution_matches"),
    run: async (t, c) => {
      const op = await insertOp(t, c);
      await t.updateTable("spreadsheet_provisioning").set({ status: "released" as never }).where("id", "=", op).execute();
    },
  },
  {
    name: "規則｜拒絕：核對紀錄缺說明",
    expect: check("spreadsheet_provisioning_resolution_complete"),
    run: (t, c) =>
      insertOp(t, c, { status: "released", resolution: "released", resolution_evidence: "not_found_after_wait", resolved_by: "x", resolved_at: new Date() }),
  },
  {
    name: "規則｜拒絕：核對紀錄缺處理人",
    expect: check("spreadsheet_provisioning_resolution_complete"),
    run: (t, c) =>
      insertOp(t, c, { status: "released", resolution: "released", resolution_evidence: "not_found_after_wait", resolution_note: "x", resolved_at: new Date() }),
  },
  {
    // 社團已綁定同一份，所以新增時的綁定檢查會通過，只剩「要建好、初始化完成」這條會擋
    name: "規則｜拒絕：直接新增「已完成」，但試算表只建到一半",
    expect: check("spreadsheet_provisioning_completed_has_sheet"),
    run: async (t, c) => {
      const id = sheetId();
      await t.updateTable("club").set({ spreadsheet_id: id }).where("id", "=", c).execute();
      await insertOp(t, c, { status: "completed", completed_at: new Date(), spreadsheet_id: id, stage: "initialize" });
    },
  },
  {
    name: "規則｜拒絕：直接新增「已完成」卻沒有試算表",
    expect: check("spreadsheet_provisioning_binding_matches"),
    run: (t, c) => insertOp(t, c, { status: "completed", completed_at: new Date() }),
  },
  {
    name: "規則｜拒絕：直接新增「已完成」，但社團沒有綁定這一份",
    expect: check("spreadsheet_provisioning_binding_matches"),
    run: (t, c) => insertOp(t, c, { status: "completed", completed_at: new Date(), spreadsheet_id: sheetId(), stage: "save" }),
  },
  {
    name: "規則｜拒絕：標成完成，但社團沒有綁定這一份",
    expect: check("spreadsheet_provisioning_binding_matches"),
    run: async (t, c) => {
      const op = await insertOp(t, c, { spreadsheet_id: sheetId(), stage: "save" });
      await t.updateTable("spreadsheet_provisioning").set({ status: "completed" as never, completed_at: new Date() }).where("id", "=", op).execute();
    },
  },
  {
    name: "規則｜拒絕：記下的 ID 被換掉",
    expect: check("spreadsheet_provisioning_identity_fixed"),
    run: async (t, c) => {
      const op = await insertOp(t, c, { spreadsheet_id: sheetId(), stage: "create" });
      await t.updateTable("spreadsheet_provisioning").set({ spreadsheet_id: sheetId() }).where("id", "=", op).execute();
    },
  },
  {
    name: "規則｜拒絕：等人核對改回建表中",
    expect: check("spreadsheet_provisioning_status_change"),
    run: async (t, c) => {
      const op = await insertOp(t, c, { status: "needs_review", review_reason: "creation_unknown" });
      await t.updateTable("spreadsheet_provisioning").set({ status: "in_progress" as never }).where("id", "=", op).execute();
    },
  },
  {
    name: "規則｜拒絕：已解除的作業再被修改",
    expect: check("spreadsheet_provisioning_finished"),
    run: async (t, c) => {
      const op = await insertOp(t, c, { status: "released", resolution: "released", resolution_evidence: "not_found_after_wait", resolution_note: "x", resolved_by: "x", resolved_at: new Date() });
      await t.updateTable("spreadsheet_provisioning").set({ review_reason: "creation_unknown" }).where("id", "=", op).execute();
    },
  },
  {
    name: "規則｜拒絕：直接刪除作業紀錄",
    expect: { reject: RESTRICT },
    run: async (t, c) => {
      const op = await insertOp(t, c);
      await t.deleteFrom("spreadsheet_provisioning").where("id", "=", op).execute();
    },
  },
  {
    name: "規則｜刪社團時，作業紀錄一起刪掉",
    expect: "accept",
    run: async (t) => {
      const other = await t.insertInto("club").values({ name: "檢查用社團（建表 C）" }).returning("id").executeTakeFirstOrThrow();
      const op = await insertOp(t, other.id);
      await t.deleteFrom("club").where("id", "=", other.id).execute();
      const left = await t.selectFrom("spreadsheet_provisioning").select("id").where("id", "=", op).executeTakeFirst();
      if (left) throw new CheckFailed("作業紀錄還在");
    },
  },
];

/**
 * 兩個人同時按、程式重啟。用真的連線、真的寫進 dev，跑完刪掉測試社團和測試帳號。
 * 回傳失敗項目數。
 */
export async function checkConcurrency(url: string): Promise<number> {
  const db = createDb(url);
  let failures = 0;
  let clubId: string | null = null;
  const userIds: string[] = [];
  const report = (name: string, ok: boolean, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "✔" : "✖"} ${name}：${ok ? "通過" : `失敗${detail}`}`);
  };
  try {
    clubId = (await db.insertInto("club").values({ name: "檢查用社團（同時按）" }).returning("id").executeTakeFirstOrThrow()).id;
    userIds.push(await addPerson(db, clubId), await addPerson(db, clubId));
    const [a, b] = userIds.map((u) => dbProvisioningStore(db, u));
    const results = await Promise.allSettled([a.reserve(clubId), b.reserve(clubId)]);
    const values = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const won = values.filter((v) => v.status === "reserved");
    const waited = values.filter((v) => v.status === "in_progress");
    const sameOp = won.length === 1 && waited.length === 1 && "operationId" in won[0] && "operationId" in waited[0] &&
      won[0].operationId === waited[0].operationId;
    report("同時按｜兩人同時登記：只有一人拿到，另一人看到同一個作業", values.length === 2 && sameOp);

    // 換一組全新的連線（等於程式重啟），作業還在、仍然擋下重建
    await db.destroy();
    const fresh = createDb(url);
    try {
      const state = await dbProvisioningStore(fresh, userIds[0]).readState(clubId);
      const again = await dbProvisioningStore(fresh, userIds[1]).reserve(clubId);
      report("重啟｜重新連線後作業還在，再按不會重建", state?.operation?.status === "in_progress" && again.status === "in_progress");
    } finally {
      await cleanup(fresh, clubId, userIds);
      await fresh.destroy();
    }
  } catch (error) {
    failures++;
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "未知";
    console.log(`✖ 同時按／重啟檢查執行失敗（${code}）`);
    // 連線池可能已關閉；用新的連線清掉測試資料
    const cleaner = createDb(url);
    try {
      await cleanup(cleaner, clubId, userIds);
    } finally {
      await cleaner.destroy();
    }
  } finally {
    await db.destroy().catch(() => {});
  }
  return failures;
}

/** 刪掉測試社團（成員、作業紀錄跟著刪）和測試帳號 */
async function cleanup(db: Kysely<Database>, clubId: string | null, userIds: string[]) {
  if (clubId) await db.deleteFrom("club").where("id", "=", clubId).execute();
  for (const id of userIds) await sql`delete from "user" where id = ${id}`.execute(db);
}
