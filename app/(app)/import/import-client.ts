// /import 在瀏覽器端呼叫 API 的小工具（D-041）。不含任何機密；AI、讀檔、寫入都在伺服器端。
// 伺服器會用原文重算，這裡算的結果只用來顯示與分批。

import { runBatches, splitBatches, type WashBatch } from "@/lib/import/batches";
import { importProblem, type ImportProblem } from "@/lib/import/client-result";
import type { DuplicateGroup } from "@/lib/import/classify";
import type { ColumnProposal, SourceMap } from "@/lib/import/column-map";
import type { GroupBlocker, GroupDecision, ImportSummary } from "@/lib/import/vendor-plan";
import type { SourceRow, VendorCandidate } from "@/lib/import/vendor-row";

/** 一次寫入的列數上限（伺服器和資料庫也會擋） */
export const COMMIT_LIMIT = 500;

export interface AnalyzedSheet {
  sheetName: string | null;
  source: string;
  headers: string[];
  keys: string[];
  firstRowNumber: number;
  rows: string[][];
  proposals: ColumnProposal[];
  aiAvailable: boolean;
}

export class ApiError extends Error {
  constructor(message: string, readonly problem: ImportProblem | null = null) {
    super(message);
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const body = await response.json().catch(() => null);
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

const messageOf = (body: Record<string, unknown>, fallback: string) =>
  typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : fallback;

/** 第 2 步：讀一個檔案的每個分頁，拿到欄位對應提案（空的分頁不列出） */
export async function analyzeFile(file: File): Promise<AnalyzedSheet[]> {
  const form = new FormData();
  form.set("file", file);
  let response: Response;
  try {
    response = await fetch("/api/import/analyze", { method: "POST", body: form });
  } catch {
    throw new ApiError("連不上伺服器，請確認網路後再試一次。");
  }
  const body = await readJson(response);
  if (!response.ok || !Array.isArray(body.sheets)) {
    throw new ApiError(messageOf(body, `讀不到「${file.name}」，請確認檔案格式後再試一次。`));
  }
  return (body.sheets as AnalyzedSheet[]).filter((sheet) => sheet.rows.length > 0);
}

export type AiFields = Pick<VendorCandidate, "contactMethod" | "contactInfo" | "contactPerson" | "otherChannels">;
export const aiFieldsOf = (c: VendorCandidate): AiFields => ({
  contactMethod: c.contactMethod, contactInfo: c.contactInfo, contactPerson: c.contactPerson, otherChannels: c.otherChannels,
});

export type WashChunkResult = { candidates: VendorCandidate[]; failedIds: string[] };

/** 送一批去 /api/import/run 整理；失敗就丟錯（由 runBatches 決定要不要重試） */
export async function runOnce(map: SourceMap, rows: SourceRow[]): Promise<WashChunkResult> {
  const response = await fetch("/api/import/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      map,
      rows: rows.map(({ id, rowNumber, raw, stagingId }) => ({ id, rowNumber, raw, ...(stagingId ? { stagingId } : {}) })),
    }),
  });
  const body = await readJson(response);
  if (!response.ok || body.ok !== true) throw new ApiError(messageOf(body, "整理失敗"));
  return { candidates: body.candidates as VendorCandidate[], failedIds: body.failedIds as string[] };
}

export interface WashResult {
  candidates: VendorCandidate[];
  /** 兩次都失敗、或 AI 漏回的列：寫進舊資料封存區「整理失敗」 */
  failed: SourceRow[];
}

/** 把整理完的批次結果收成 candidates＋failed：失敗的批次整批算失敗，成功批次裡 AI 漏回的列也算失敗 */
export function collectWash(
  batches: readonly WashBatch<SourceRow>[],
  results: readonly (WashChunkResult | null)[],
  source?: number,
): WashResult {
  const candidates: VendorCandidate[] = [];
  const failed: SourceRow[] = [];
  for (const batch of batches) {
    if (source !== undefined && batch.source !== source) continue;
    const result = results[batch.index];
    if (!result) {
      failed.push(...batch.rows);
      continue;
    }
    const missing = new Set(result.failedIds);
    candidates.push(...result.candidates);
    failed.push(...batch.rows.filter((row) => missing.has(row.id)));
  }
  return { candidates, failed };
}

/**
 * 補寫封存區用：一個來源一批一批整理（每批 50 列，失敗自動重試一次，見 lib/import/batches.ts）。
 * onProgress 收到這個來源已經處理完的列數。
 */
export async function washInBatches(
  map: SourceMap,
  rows: SourceRow[],
  onProgress: (done: number) => void,
): Promise<WashResult> {
  const batches = splitBatches([{ rows }]);
  const state = await runBatches(batches, (batch) => runOnce(map, batch.rows), {
    onUpdate: (s) => onProgress(batches.reduce((n, b, i) => n + (s.statuses[i] === "done" || s.statuses[i] === "failed" ? b.rows.length : 0), 0)),
  });
  return collectWash(batches, state.results);
}

/** IMP-YYYYMMDD-HHMMSS；同一次匯入要好幾批時，每批往後加 1 秒，編號才不會重複 */
export function batchIdAt(base: Date, offsetSeconds = 0): string {
  const at = new Date(base.getTime() + offsetSeconds * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `IMP-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
}

export type CommitResult = { summary: ImportSummary } | { blockers: GroupBlocker[]; message: string };

async function postCommit(payload: Record<string, unknown>): Promise<CommitResult> {
  let response: Response;
  try {
    response = await fetch("/api/import/commit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // 送出後連不上：不知道有沒有寫進去，不能重送
    const problem = importProblem({}, 0, true);
    throw new ApiError(problem.message, problem);
  }
  const body = await readJson(response);
  if (response.ok && body.ok === true) return { summary: body.summary as ImportSummary };
  if (body.code === "blocked" && Array.isArray(body.blockers)) {
    return { blockers: body.blockers as GroupBlocker[], message: messageOf(body, "") };
  }
  const problem = importProblem(body, response.status, true);
  throw new ApiError(problem.message, problem);
}

export interface UploadSource {
  map: SourceMap;
  candidates: VendorCandidate[];
  failed: SourceRow[];
  exactDuplicates: number;
}

export interface UploadChunk {
  mode: "upload";
  batchId: string;
  sources: SourceMap[];
  rows: { id: string; rowNumber: number; source: string; raw: Record<string, string>; ai: AiFields }[];
  failed: { id: string; rowNumber: number; source: string; raw: Record<string, string> }[];
  exactDuplicates: number;
  /** 「補寫剩下的」：中斷的那一批 */
  resumeOf?: string;
}

/** 上傳模式寫入：超過 500 列就分成幾批，每批一個批次編號（同一批重送不會寫兩次） */
export function uploadChunks(sources: UploadSource[], base: Date): UploadChunk[] {
  type Item = { source: UploadSource; kind: "row" | "failed"; index: number };
  const items: Item[] = [];
  for (const source of sources) {
    source.candidates.forEach((_, index) => items.push({ source, kind: "row", index }));
    source.failed.forEach((_, index) => items.push({ source, kind: "failed", index }));
  }
  const chunks: UploadChunk[] = [];
  for (let start = 0, n = 0; start < items.length; start += COMMIT_LIMIT, n++) {
    const slice = items.slice(start, start + COMMIT_LIMIT);
    chunks.push({
      mode: "upload",
      batchId: batchIdAt(base, n),
      sources: [...new Set(slice.map((item) => item.source))].map((source) => source.map),
      rows: slice.filter((item) => item.kind === "row").map(({ source, index }) => {
        const c = source.candidates[index];
        return { id: c.id, rowNumber: c.rowNumber, source: c.source, raw: c.raw, ai: aiFieldsOf(c) };
      }),
      failed: slice.filter((item) => item.kind === "failed").map(({ source, index }) => {
        const r = source.failed[index];
        return { id: r.id, rowNumber: r.rowNumber, source: r.source, raw: r.raw };
      }),
      // 完全相同而去除的列只算一次：算在第一批
      exactDuplicates: n === 0 ? sources.reduce((sum, source) => sum + source.exactDuplicates, 0) : 0,
    });
  }
  return chunks;
}

export async function commitUpload(chunk: UploadChunk): Promise<ImportSummary> {
  const result = await postCommit({ ...chunk });
  if (!("summary" in result)) throw new ApiError(result.message || "這批資料還不能寫入。");
  return result.summary;
}

export interface StagingCommit {
  batchId: string;
  include: ("duplicate" | "failed" | "legacy")[];
  decisions?: Record<string, GroupDecision>;
  rewashed?: { stagingId: string; ai: AiFields | null }[];
  batchIds?: string[];
}

export function commitStaging(payload: StagingCommit): Promise<CommitResult> {
  return postCommit({ mode: "staging", ...payload });
}

export interface PendingGroup extends DuplicateGroup {
  rows: VendorCandidate[];
}

export interface PendingState {
  counts: { duplicateRows: number; duplicateGroups: number; failedRows: number; legacyRows: number; unreadable: number };
  groups: PendingGroup[];
  failed: { stagingId: string; rowNumber: number; source: string; raw: Record<string, string>; map: SourceMap | null }[];
}

export async function fetchPending(batchIds: string[] = []): Promise<PendingState> {
  const query = batchIds.map((id) => `batch=${encodeURIComponent(id)}`).join("&");
  let response: Response;
  try {
    response = await fetch(`/api/import/pending${query ? `?${query}` : ""}`, { cache: "no-store" });
  } catch {
    throw new ApiError("連不上伺服器，請確認網路後重新整理。");
  }
  const body = await readJson(response);
  if (!response.ok || typeof body.counts !== "object") {
    throw new ApiError(messageOf(body, "暫時讀不到舊資料封存區，請稍後重新整理。"));
  }
  return body as unknown as PendingState;
}

export const pendingTotal = (counts: PendingState["counts"]) => counts.duplicateRows + counts.failedRows + counts.legacyRows;
