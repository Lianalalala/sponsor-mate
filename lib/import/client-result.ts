// 前端只分類 /api/import/commit 的回應、避免誤重送；能不能解除批次由伺服器（BatchStore、核對這一批）決定。
//
// 分四種（GOAL-FIX F1：busy、already_done 不再一律說「需要核對」）：
//   error         這批還沒寫入（寫入前就停下）：照伺服器的訊息顯示，可以回到開頭
//   busy          另一批正在寫入：這批沒寫，等它完成
//   already_done  這批之前已經完整寫入：不會重寫，去「紀錄」看結果
//   needs_review  可能寫了一部分、或不知道有沒有寫進去：到頁面上方的狀態卡按「核對這一批」

export type ImportProblemKind = "error" | "busy" | "already_done" | "needs_review";
export interface ImportProblem { kind: ImportProblemKind; message: string; rows: number[] }

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const IMPORT_REVIEW_MESSAGE =
  "這批寫入時中斷了，資料可能只寫進一部分，也可能還沒寫進去。系統先暫停匯入，避免同一份資料寫兩次。" +
  "請按頁面上方的「核對這一批」，系統會重新讀社團資料庫，告訴你實際寫進去多少、下一步可以怎麼做。" +
  "如果上方沒有出現「核對這一批」，代表這批沒有被保留，可以直接重新匯入。";
export const IMPORT_BUSY_MESSAGE = "有另一批資料正在寫入，這批還沒有寫入。請等一下（通常不到 1 分鐘），重新整理頁面後再匯入。";
export const IMPORT_ALREADY_DONE_MESSAGE = "這批資料已經寫入過了，不會重複寫入。可以到「紀錄」分頁看這批的結果。";

/** 伺服器保證「這批還沒寫入」的代碼 */
const SAFE_BEFORE_WRITE = [
  "bad_request", "not_signed_in", "forbidden", "not_configured", "no_spreadsheet", "sheet_unreadable", "changed",
  "schema_outdated", "reserve_failed", "nothing", "mismatch",
];

export function hasImportCounts(value: unknown, fields: readonly string[]): boolean {
  return record(value) && fields.every(field => Number.isSafeInteger(value[field]) && (value[field] as number) >= 0);
}

export function importProblem(data: unknown, status: number, writeAttempted: boolean): ImportProblem {
  const body = record(data) ? data : {};
  const code = typeof body.code === "string" ? body.code : "";
  const rows = Array.isArray(body.rows) ? body.rows.filter((row): row is number => Number.isSafeInteger(row) && row > 0) : [];
  if (code === "busy") return { kind: "busy", message: IMPORT_BUSY_MESSAGE, rows };
  if (code === "already_done") return { kind: "already_done", message: IMPORT_ALREADY_DONE_MESSAGE, rows };
  const review = ["needs_review", "write_unconfirmed"].includes(code) ||
    (writeAttempted && ![400, 401, 403].includes(status) && !SAFE_BEFORE_WRITE.includes(code));
  const text = typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : "";
  const message = review ? IMPORT_REVIEW_MESSAGE : text.trim().slice(0, 1200) || "處理時發生錯誤，請核對資料與登入狀態。";
  return { kind: review ? "needs_review" : "error", message, rows };
}
