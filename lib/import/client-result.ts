// 前端只分類回應、避免誤重送；跨程序保留與解除仍由持久化 BatchStore 決定。
export interface ImportProblem { kind: "error" | "needs_review"; message: string; rows: number[] }
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
export const IMPORT_REVIEW_MESSAGE = "這批匯入結果需要核對，請勿再次送出或重新匯入同一檔案。資料可能尚未寫入或僅寫入部分；請由專案開發者核對持久化批次與社團資料庫，本頁不會解除保留。";

export function hasImportCounts(value: unknown, fields: readonly string[]): boolean {
  return record(value) && fields.every(field => Number.isSafeInteger(value[field]) && (value[field] as number) >= 0);
}

export function importProblem(data: unknown, status: number, writeAttempted: boolean): ImportProblem {
  const body = record(data) ? data : {};
  const code = typeof body.code === "string" ? body.code : "";
  const safeBeforeWrite = ["bad_request", "not_signed_in", "forbidden", "not_configured", "no_spreadsheet", "sheet_unreadable", "changed"];
  const review = ["needs_review", "write_unconfirmed", "busy", "already_done"].includes(code) ||
    (writeAttempted && ![400, 401, 403].includes(status) && !safeBeforeWrite.includes(code));
  const text = typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : "";
  const message = review ? IMPORT_REVIEW_MESSAGE : text.trim().slice(0, 1200) || "處理時發生錯誤，請核對資料與登入狀態。";
  return { kind: review ? "needs_review" : "error", message,
    rows: Array.isArray(body.rows) ? body.rows.filter((row): row is number => Number.isSafeInteger(row) && row > 0) : [] };
}
