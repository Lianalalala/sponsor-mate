// 內部接線核心；不讀 Next request API／環境，不含 Gmail、SQL 或排程佇列。
import type { SendAttemptRequest, SendAttemptSession } from "../mail-send/attempts.ts";
import type { MailWritebackCode, MailWritebackKickoffStore, MailWritebackResult, WritebackTrigger } from "./mail-writeback-contract.ts";

export type MailWritebackKickoffResult = {
  readonly status: "scheduled" | "complete" | "pending" | "needs_review" | "blocked";
  readonly code?: MailWritebackCode;
};
export interface MailWritebackRunner {
  writeSentAttempt(request: SendAttemptRequest, session: SendAttemptSession): Promise<MailWritebackResult>;
}
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/**
 * Route Handler 日後注入 schedule: task => after(task)，只在交易B已提交後呼叫。
 * scheduled 不等於已執行／成功；callback 可能不執行或中斷，唯一 outbox 必須持續保留。
 * 跨程序防重複完全依賴 Liana 的 claim／lease／不可逆 beginAppend，沒有記憶體旗標取代持久化。
 */
export function createMailWritebackKickoff(deps: {
  readonly store: MailWritebackKickoffStore;
  readonly worker: MailWritebackRunner;
  readonly schedule: (task: () => Promise<void>) => void;
  /** 只回固定結果代碼，禁止把原始例外、Session、Token 或完整信件寫入紀錄。 */
  readonly report?: (result: MailWritebackResult) => void;
}) {
  async function schedule(request: SendAttemptRequest, session: SendAttemptSession, trigger: WritebackTrigger): Promise<MailWritebackKickoffResult> {
    if (!request || Object.keys(request).length !== 1 || !text(request.attemptId) || !text(session?.sessionId)) {
      return { status: "blocked", code: "invalid_request" };
    }
    const identity = Object.freeze({ attemptId: request.attemptId });
    const trustedSession = Object.freeze({ sessionId: session.sessionId });
    try {
      const ready = await deps.store.readCommittedOutbox(identity, trustedSession, trigger);
      if (ready.status !== "ready") return ready;
      const job = ready.job;
      if (job.source !== "committed_sent_outbox" || job.attemptId !== identity.attemptId ||
        ![job.jobId, job.clubId, job.mailId, job.spreadsheetId].every(text) || !/^[A-Za-z0-9_-]+$/.test(job.spreadsheetId) ||
        !["pending", "needs_review"].includes(job.status)) return { status: "blocked", code: "invalid_metadata" };
      if (trigger === "after_sent_commit" && job.status === "needs_review") return { status: "needs_review" };
      try {
        deps.schedule(async () => {
          let result: MailWritebackResult;
          try { result = await deps.worker.writeSentAttempt(identity, trustedSession); }
          catch { result = { status: "unknown", code: "unavailable" }; }
          // 不在這裡重設 claim／lease／append 記號；中斷後由 Store 決定 reconcile_only。
          try { deps.report?.(result); } catch { /* 記錄失敗不重跑 worker */ }
        });
      } catch { return { status: job.status, code: "unavailable" }; }
      return { status: "scheduled" };
    } catch { return { status: "blocked", code: "unavailable" }; }
  }
  return {
    afterSentCommit: (request: SendAttemptRequest, session: SendAttemptSession) => schedule(request, session, "after_sent_commit"),
    retryWriteback: (request: SendAttemptRequest, session: SendAttemptSession) => schedule(request, session, "authorized_retry"),
  };
}
