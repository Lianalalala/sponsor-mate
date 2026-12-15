// 開發模式的查詢計數器（M2）：量「權限檢查」花了多久、查了幾次資料庫。
// 用 AsyncLocalStorage 只算包在 measure() 裡的那段；不記錄 SQL、參數、email 或 token。

import { AsyncLocalStorage } from "node:async_hooks";

const store = new AsyncLocalStorage<{ queries: number }>();

/** lib/db/index.ts 的 Kysely log 每執行一個查詢呼叫一次 */
export function countQuery(): void {
  const s = store.getStore();
  if (s) s.queries++;
}

/** 執行 fn，回傳結果與這段期間的查詢次數、耗時（毫秒） */
export async function measureQueries<T>(fn: () => Promise<T>): Promise<{ result: T; queries: number; ms: number }> {
  const meter = { queries: 0 };
  const start = performance.now();
  const result = await store.run(meter, fn);
  return { result, queries: meter.queries, ms: Math.round(performance.now() - start) };
}
