// 內部 worker；正式由 mail-send/delivery.ts 的 server-only 入口使用。
import { createHash } from "node:crypto";
import type { SendAttemptRequest, SendAttemptSession } from "../mail-send/attempts.ts";
import type { ClubDeliveryDependencies } from "../mail-send/club-delivery-deps.ts";
import { MAIL_COLUMNS, SHEET_NAMES } from "./schema.ts";
import { RECORD_COLUMNS } from "../washing/write-plan.ts";
import { mapSentMailRow, MailRowError } from "./mail-row.ts";
import { createSheetsTransport, type SheetCell, type SheetsConnection } from "./transport.ts";
import type { MailWritebackClaim, MailWritebackCode, MailWritebackOutcome, MailWritebackResult, MailWritebackStore } from "./mail-writeback-contract.ts";

export interface MailWritebackTransport {
  readValues(range: string): Promise<SheetCell[][]>;
  appendRows(range: string, rows: readonly (readonly SheetCell[])[]): Promise<{ updatedRange: string; updatedRows: number }>;
}
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const sheetRange = `'${SHEET_NAMES.mails}'`;
const lastColumn = String.fromCharCode(64 + MAIL_COLUMNS.length);
const escapedTitle = SHEET_NAMES.mails.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const appendRangePattern = new RegExp(`^(?:'${escapedTitle}'|${escapedTitle})!A(\\d+):${lastColumn}\\1$`);
const unavailable = (): MailWritebackResult => ({ status: "unknown", code: "unavailable" });
class BindingConflict extends Error {}
function checkRecordRelation(table: SheetCell[][], claim: MailWritebackClaim): "same" | "conflict" | "schema" {
  if (!Array.isArray(table) || table.length < 2 || !Array.isArray(table[0]) || table[0].length !== RECORD_COLUMNS.length ||
    RECORD_COLUMNS.some((c, i) => table[0][i] !== c)) return "schema";
  const relation = claim.snapshot.relation;
  const found = table.slice(2).filter(row => Array.isArray(row) && row[RECORD_COLUMNS.indexOf("往來ID")] === relation.recordId);
  if (found.length !== 1 || found[0].length > RECORD_COLUMNS.length ||
    found[0][RECORD_COLUMNS.indexOf("廠商ID")] !== relation.vendorId ||
    found[0][RECORD_COLUMNS.indexOf("活動ID")] !== relation.eventId) return "conflict";
  return "same";
}
function checkTable(table: SheetCell[][], mailId: string, row: readonly string[]): "absent" | "same" | "conflict" | "schema" {
  if (!Array.isArray(table) || table.length < 2 || !Array.isArray(table[0]) ||
    table[0].length !== MAIL_COLUMNS.length || MAIL_COLUMNS.some((c, i) => table[0][i] !== c)) return "schema";
  const data = table.slice(2);
  if (data.some(r => !Array.isArray(r) || r.length > MAIL_COLUMNS.length ||
    (r.some(c => c !== "") && (typeof r[0] !== "string" || !r[0].trim())))) return "conflict";
  const found = data.filter(r => r[0] === mailId);
  if (found.length === 0) return "absent";
  if (found.length !== 1 || row.some((cell, i) => cell !== (found[0][i] ?? ""))) return "conflict";
  return "same";
}

export function createMailWritebackWorker(deps: {
  readonly store: MailWritebackStore;
  readonly getAccessToken: ClubDeliveryDependencies["getAccessToken"];
  readonly getSpreadsheetId: ClubDeliveryDependencies["getSpreadsheetId"];
  readonly makeTransport: (connection: SheetsConnection) => MailWritebackTransport;
}) {
  async function finish(claim: MailWritebackClaim, outcome: MailWritebackOutcome): Promise<MailWritebackResult> {
    try { return await deps.store.finish(claim.execution, outcome) ? outcome : unavailable(); }
    catch { return unavailable(); }
  }
  return {
    async writeSentAttempt(request: SendAttemptRequest, session: SendAttemptSession): Promise<MailWritebackResult> {
      if (!request || Object.keys(request).length !== 1 || !text(request.attemptId) || !text(session?.sessionId)) {
        return { status: "blocked", code: "invalid_request" };
      }
      let claim: MailWritebackClaim;
      try {
        const taken = await deps.store.claim(Object.freeze({ attemptId: request.attemptId }), Object.freeze({ sessionId: session.sessionId }));
        if (taken.status !== "claimed") return taken;
        claim = structuredClone(taken.value);
      } catch { return unavailable(); }
      const { execution, snapshot, sheet } = claim;
      if (![execution.jobId, execution.claimId, execution.mailId].every(text) ||
        !Number.isSafeInteger(execution.version) || execution.version < 1 ||
        execution.attemptId !== request.attemptId || execution.attemptId !== snapshot.attempt.id ||
        execution.clubId !== snapshot.attempt.binding.clubId || execution.mailId !== snapshot.mailId ||
        sheet.clubId !== execution.clubId || sheet.spreadsheetId !== execution.spreadsheetId ||
        !/^[A-Za-z0-9_-]+$/.test(sheet.spreadsheetId) || !["append_once", "reconcile_only"].includes(claim.action)) {
        return finish(claim, { status: "conflict", code: "invalid_metadata" });
      }
      let row: readonly string[];
      try { row = mapSentMailRow(snapshot); }
      catch (error) {
        const code = error instanceof MailRowError ? error.code : "invalid_metadata";
        // 只有尚未 append 的缺少內容參照可等待補齊；錯誤 sent／核准／附件證據交 needs_review。
        return finish(claim, { status: claim.action === "reconcile_only" ? "unknown" : code === "missing_reference" ? "pending" : "conflict", code });
      }
      let began = claim.action === "reconcile_only";
      let bindingChanged = false;
      try {
        const verifyBinding = async () => {
          const current = await deps.getSpreadsheetId(execution.clubId);
          if (!current || current !== execution.spreadsheetId || current !== sheet.spreadsheetId || sheet.clubId !== execution.clubId) {
            bindingChanged = true;
            throw new BindingConflict();
          }
        };
        await verifyBinding();
        const client = deps.makeTransport({ spreadsheetId: sheet.spreadsheetId,
          getAccessToken: async () => {
            await verifyBinding();
            const token = await deps.getAccessToken(execution.clubId);
            await verifyBinding();
            return token;
          } });
        const read = async (range: string) => { await verifyBinding(); return client.readValues(range); };
        const relation = checkRecordRelation(await read(`'${SHEET_NAMES.records}'`), claim);
        if (relation !== "same") return finish(claim, { status: "conflict",
          code: relation === "schema" ? "schema_mismatch" : "row_conflict" });
        const found = checkTable(await read(sheetRange), execution.mailId, row);
        if (found === "schema" || found === "conflict") return finish(claim, {
          status: "conflict", code: found === "schema" ? "schema_mismatch" : "row_conflict" });
        if (found === "same") return finish(claim, { status: "complete" });
        if (claim.action === "reconcile_only") return finish(claim, { status: "unknown", code: "write_unconfirmed" });
        const digest = createHash("sha256").update(JSON.stringify(row), "utf8").digest("hex");
        await verifyBinding();
        // 必須在 HTTP 前成功持久化不可逆寫入記號；失敗或 commit 不明都不能 append。
        // await 拋錯也可能已 commit；先採用結果不明路徑，不能把工作回復為可再次 append。
        began = true;
        if (!await deps.store.beginAppend(execution, digest)) return unavailable();
        await verifyBinding();
        const updated = await client.appendRows(`${sheetRange}!A3:${lastColumn}`, [row]);
        const match = appendRangePattern.exec(updated.updatedRange);
        if (updated.updatedRows !== 1 || !match || Number(match[1]) < 3) {
          return finish(claim, { status: "unknown", code: "write_unconfirmed" });
        }
        const confirmed = checkTable(await read(sheetRange), execution.mailId, row);
        if (confirmed === "same") return finish(claim, { status: "complete" });
        return finish(claim, { status: confirmed === "conflict" || confirmed === "schema" ? "conflict" : "unknown",
          code: confirmed === "schema" ? "schema_mismatch" : confirmed === "conflict" ? "row_conflict" : "write_unconfirmed" });
      } catch (error) {
        if (bindingChanged || error instanceof BindingConflict) return finish(claim, { status: "conflict", code: "binding_conflict" });
        const code: MailWritebackCode = began ? "write_unconfirmed" : "unavailable";
        return finish(claim, { status: began ? "unknown" : "pending", code });
      }
    },
  };
}

/** 正式 HTTP 組裝；仍須注入可信 DAL／持久化 Store 與社團 Token Provider，沒有環境檔讀取。 */
export function createGoogleMailWritebackWorker(deps: {
  readonly store: MailWritebackStore;
  readonly getAccessToken: ClubDeliveryDependencies["getAccessToken"];
  readonly getSpreadsheetId: ClubDeliveryDependencies["getSpreadsheetId"];
  readonly fetcher: typeof fetch;
}) {
  return createMailWritebackWorker({ ...deps, makeTransport: connection => createSheetsTransport(connection, deps.fetcher) });
}
