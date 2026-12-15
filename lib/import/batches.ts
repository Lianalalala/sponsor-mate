// 整理中等待頁的分批規則（M4）。純函式，瀏覽器和測試都可以用；真正呼叫 API 的 run 由呼叫端傳進來。
//
// - 每批 50 列；好幾個來源（檔案／分頁）依序接起來切，不跨來源
// - 進度只看「整理好的批次」：已整理 150／396 列
// - 某一批失敗自動重試一次；還是失敗就記成失敗，其他批照做
// - 只重試失敗的批次，已完成的不重做
// - 預估剩餘時間用已完成批次的平均時間算（P1）

/** 一批送去整理的列數（API 上限 60） */
export const RUN_BATCH = 50;
/** 失敗後自動重試的次數 */
export const AUTO_RETRIES = 1;

export interface WashBatch<R> {
  /** 第幾批（從 0 開始） */
  index: number;
  /** 第幾個來源 */
  source: number;
  rows: R[];
  /** 這一批在全部列裡是第幾列到第幾列（從 1 開始），畫面顯示用 */
  first: number;
  last: number;
}

export type BatchStatus = "pending" | "running" | "done" | "failed";

/** 依來源切批：每個來源各自每 50 列一批 */
export function splitBatches<R>(sources: readonly { rows: readonly R[] }[], size = RUN_BATCH): WashBatch<R>[] {
  const batches: WashBatch<R>[] = [];
  let offset = 0;
  sources.forEach((source, sourceIndex) => {
    for (let start = 0; start < source.rows.length; start += size) {
      const rows = source.rows.slice(start, start + size);
      batches.push({ index: batches.length, source: sourceIndex, rows, first: offset + start + 1, last: offset + start + rows.length });
    }
    offset += source.rows.length;
  });
  return batches;
}

export interface BatchProgress {
  /** 整理好的列數（只算成功的批次） */
  doneRows: number;
  totalRows: number;
  doneBatches: number;
  totalBatches: number;
  /** 失敗的批次（index） */
  failed: number[];
  /** 全部批次都跑過了（成功或失敗） */
  finished: boolean;
}

export function batchProgress<R>(batches: readonly WashBatch<R>[], statuses: readonly BatchStatus[]): BatchProgress {
  let doneRows = 0;
  let doneBatches = 0;
  const failed: number[] = [];
  batches.forEach((batch, i) => {
    if (statuses[i] === "done") {
      doneRows += batch.rows.length;
      doneBatches += 1;
    } else if (statuses[i] === "failed") failed.push(batch.index);
  });
  const totalRows = batches.reduce((n, b) => n + b.rows.length, 0);
  return {
    doneRows,
    totalRows,
    doneBatches,
    totalBatches: batches.length,
    failed,
    finished: batches.every((_, i) => statuses[i] === "done" || statuses[i] === "failed"),
  };
}

/** 等待頁上的文字：已整理 150／396 列 */
export function progressText(progress: Pick<BatchProgress, "doneRows" | "totalRows">): string {
  return `已整理 ${progress.doneRows}／${progress.totalRows} 列`;
}

export interface BatchRunState<T> {
  statuses: BatchStatus[];
  /** 成功批次的結果；沒成功是 null */
  results: (T | null)[];
  /** 成功批次花的時間（毫秒）；沒成功是 null */
  durations: (number | null)[];
}

export function emptyRunState<R, T>(batches: readonly WashBatch<R>[]): BatchRunState<T> {
  return { statuses: batches.map(() => "pending"), results: batches.map(() => null), durations: batches.map(() => null) };
}

/**
 * 依序跑還沒成功的批次（pending、failed）；已經 done 的不重做。
 * 每一批失敗會自動重試 retries 次，還是失敗就記成 failed，繼續下一批。
 * onUpdate 每次狀態改變都會收到新的狀態（不要改它）。
 */
export async function runBatches<R, T>(
  batches: readonly WashBatch<R>[],
  run: (batch: WashBatch<R>) => Promise<T>,
  options: {
    state?: BatchRunState<T>;
    retries?: number;
    now?: () => number;
    onUpdate?: (state: BatchRunState<T>) => void;
    /** 使用者按「取消」（還沒開始寫入）：每一批開始前檢查，回 true 就停下，剩下的維持 pending（F2） */
    shouldStop?: () => boolean;
  } = {},
): Promise<BatchRunState<T>> {
  const { retries = AUTO_RETRIES, now = Date.now, onUpdate } = options;
  const base = options.state ?? emptyRunState<R, T>(batches);
  let state: BatchRunState<T> = { statuses: [...base.statuses], results: [...base.results], durations: [...base.durations] };
  const update = (i: number, status: BatchStatus, result: T | null = state.results[i], duration: number | null = state.durations[i]) => {
    state = {
      statuses: state.statuses.map((s, j) => (j === i ? status : s)),
      results: state.results.map((r, j) => (j === i ? result : r)),
      durations: state.durations.map((d, j) => (j === i ? duration : d)),
    };
    onUpdate?.(state);
  };

  for (const batch of batches) {
    const i = batch.index;
    if (state.statuses[i] === "done") continue;
    if (options.shouldStop?.()) break;
    update(i, "running", null, null);
    let ok = false;
    for (let attempt = 0; attempt <= retries && !ok; attempt++) {
      const started = now();
      try {
        const result = await run(batch);
        update(i, "done", result, now() - started);
        ok = true;
      } catch {
        // 下一次重試；錯誤內容不記（可能含資料）
      }
    }
    if (!ok) update(i, "failed", null, null);
  }
  return state;
}

/** 預估剩餘時間（毫秒）：已完成批次的平均時間 × 還沒跑的批次數；還沒有完成的批次就是 null */
export function estimateRemainingMs(state: Pick<BatchRunState<unknown>, "statuses" | "durations">): number | null {
  const done = state.durations.filter((d): d is number => d !== null);
  if (done.length === 0) return null;
  const remaining = state.statuses.filter((s) => s === "pending" || s === "running").length;
  return Math.round((done.reduce((a, b) => a + b, 0) / done.length) * remaining);
}

/** 預估剩餘時間的文字：約 2 分鐘／不到 1 分鐘 */
export function etaText(ms: number | null): string | null {
  if (ms === null) return null;
  if (ms <= 0) return null;
  const minutes = Math.round(ms / 60000);
  return minutes < 1 ? "預估不到 1 分鐘" : `預估還要約 ${minutes} 分鐘`;
}
