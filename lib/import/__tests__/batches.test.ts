// M4：整理中等待頁的分批、進度、重試。純函式，run 用假的（不呼叫 AI、不連 API）。
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  batchProgress,
  emptyRunState,
  estimateRemainingMs,
  etaText,
  progressText,
  runBatches,
  splitBatches,
  type BatchStatus,
} from "../batches.ts";

const rows = (n: number) => Array.from({ length: n }, (_, i) => `row-${i + 1}`);

describe("分批", () => {
  it("396 列分成 8 批（50×7＋46）", () => {
    const batches = splitBatches([{ rows: rows(396) }]);
    assert.equal(batches.length, 8);
    assert.deepEqual(batches.map((b) => b.rows.length), [50, 50, 50, 50, 50, 50, 50, 46]);
    assert.deepEqual([batches[2].first, batches[2].last], [101, 150]);
    assert.deepEqual([batches[7].first, batches[7].last], [351, 396]);
  });

  it("好幾個來源各自切批，不跨來源；列號接著算", () => {
    const batches = splitBatches([{ rows: rows(60) }, { rows: rows(30) }]);
    assert.deepEqual(batches.map((b) => [b.source, b.rows.length, b.first, b.last]), [[0, 50, 1, 50], [0, 10, 51, 60], [1, 30, 61, 90]]);
  });

  it("進度依完成批次正確計算：已整理 150／396 列", () => {
    const batches = splitBatches([{ rows: rows(396) }]);
    const statuses: BatchStatus[] = ["done", "done", "done", "running", "pending", "pending", "pending", "pending"];
    const progress = batchProgress(batches, statuses);
    assert.equal(progress.doneRows, 150);
    assert.equal(progress.doneBatches, 3);
    assert.equal(progressText(progress), "已整理 150／396 列");
    assert.equal(progress.finished, false);
    const all = batchProgress(batches, batches.map(() => "done"));
    assert.equal(progressText(all), "已整理 396／396 列");
    assert.equal(all.finished, true);
  });
});

describe("失敗重試", () => {
  it("第 3 批失敗 → 自動重試一次 → 仍失敗時只回報第 3 批，其他批結果保留", async () => {
    const batches = splitBatches([{ rows: rows(396) }]);
    const calls: number[] = [];
    const state = await runBatches(batches, async (batch) => {
      calls.push(batch.index);
      if (batch.index === 2) throw new Error("AI 沒回應");
      return `ok-${batch.index}`;
    });
    // 第 3 批（index 2）跑了兩次：第一次＋自動重試一次
    assert.equal(calls.filter((i) => i === 2).length, 2);
    assert.equal(calls.length, 9);
    const progress = batchProgress(batches, state.statuses);
    assert.deepEqual(progress.failed, [2]);
    assert.equal(progress.doneRows, 346);
    assert.equal(progress.finished, true);
    assert.equal(state.results[2], null);
    assert.deepEqual(state.results.filter((r) => r !== null), ["ok-0", "ok-1", "ok-3", "ok-4", "ok-5", "ok-6", "ok-7"]);
  });

  it("自動重試成功就不算失敗", async () => {
    const batches = splitBatches([{ rows: rows(120) }]);
    let failedOnce = false;
    const state = await runBatches(batches, async (batch) => {
      if (batch.index === 1 && !failedOnce) {
        failedOnce = true;
        throw new Error("暫時失敗");
      }
      return batch.index;
    });
    assert.deepEqual(state.statuses, ["done", "done", "done"]);
  });

  it("只重試失敗的批次，已完成的不重做", async () => {
    const batches = splitBatches([{ rows: rows(396) }]);
    const first = await runBatches(batches, async (batch) => {
      if (batch.index === 2 || batch.index === 5) throw new Error("失敗");
      return batch.index;
    });
    const calls: number[] = [];
    const second = await runBatches(batches, async (batch) => {
      calls.push(batch.index);
      return batch.index;
    }, { state: first });
    assert.deepEqual(calls, [2, 5]);
    assert.deepEqual(batchProgress(batches, second.statuses).failed, []);
    assert.deepEqual(second.results, [0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("每次狀態改變都通知，等待頁可以即時更新", async () => {
    const batches = splitBatches([{ rows: rows(100) }]);
    const seen: string[] = [];
    await runBatches(batches, async () => "ok", { onUpdate: (s) => seen.push(s.statuses.join(",")) });
    assert.deepEqual(seen, ["running,pending", "done,pending", "done,running", "done,done"]);
  });
});

describe("取消（F2）", () => {
  it("按取消後，剩下的批次不跑、維持 pending；已完成的保留", async () => {
    const batches = splitBatches([{ rows: Array.from({ length: 150 }, (_, i) => i) }]);
    let ran = 0;
    let cancel = false;
    const state = await runBatches(batches, async () => { ran++; if (ran === 1) cancel = true; return "ok"; }, { shouldStop: () => cancel });
    assert.equal(ran, 1);
    assert.deepEqual(state.statuses, ["done", "pending", "pending"]);
  });
});

describe("預估剩餘時間（P1）", () => {
  it("用已完成批次的平均時間 × 還沒跑的批次數", async () => {
    const batches = splitBatches([{ rows: rows(396) }]);
    let clock = 0;
    let snapshot = emptyRunState<string, number>(batches);
    await runBatches(batches, async (batch) => {
      clock += batch.index === 0 ? 10000 : 20000; // 第一批 10 秒，第二批 20 秒
      return batch.index;
    }, {
      now: () => clock,
      onUpdate: (s) => {
        if (s.statuses.filter((x) => x === "done").length === 2 && snapshot.statuses[1] !== "done") snapshot = s;
      },
    });
    // 兩批平均 15 秒，還剩 6 批 → 90 秒
    assert.equal(estimateRemainingMs(snapshot), 90000);
    assert.equal(etaText(90000), "預估還要約 2 分鐘");
    assert.equal(etaText(20000), "預估不到 1 分鐘");
    assert.equal(estimateRemainingMs(emptyRunState(batches)), null);
  });
});
