import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { deliveryHarness, deliverySession, deliveryForeignSession } from "../../mail-send/__tests__/helpers/delivery-fixture.ts";
import { createMailWritebackKickoff } from "../mail-writeback-kickoff.ts";
import type { MailWritebackKickoffStore, MailWritebackResult } from "../mail-writeback-contract.ts";
const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error("禁止真實 HTTP"); }; });
after(() => { globalThis.fetch = originalFetch; });

function fixture() {
  const h = deliveryHarness(), tasks: (() => Promise<void>)[] = [], reports: MailWritebackResult[] = [];
  const store: MailWritebackKickoffStore = {
    async readCommittedOutbox(request, session, trigger) {
      const member = h.state.sessions.get(session.sessionId);
      if (!member?.active || !member.actor.canReadAttempts || (trigger === "authorized_retry" && member.actor.role !== "pr_lead")) {
        return { status: "blocked", code: "access_denied" };
      }
      const job = h.jobs.get(request.attemptId), attempt = h.state.attempts.get(request.attemptId)?.record;
      if (!job || attempt?.status !== "sent" || attempt.binding.clubId !== member.actor.clubId) return { status: "blocked", code: "invalid_sent" };
      if (job.persistedState === "complete") return { status: "complete" };
      return { status: "ready", job: { source: "committed_sent_outbox", status: job.persistedState,
        attemptId: request.attemptId, jobId: `fixture-job-${request.attemptId}`, clubId: member.actor.clubId,
        mailId: job.snapshot.mailId, spreadsheetId: job.sheet.spreadsheetId } };
    },
  };
  const deps = { store, worker: h.worker, schedule: (task: () => Promise<void>) => { tasks.push(task); },
    report: (result: MailWritebackResult) => { reports.push(result); } };
  return { h, tasks, reports, deps, kickoff: createMailWritebackKickoff(deps) };
}

describe("after() kickoff（Fake Store＋排程器，不保證執行，不建立公開 Route）", () => {
  it("只有 sending／交易B回滾／沒有唯一 outbox 時不能排程", async () => {
    for (const rollback of [false, true]) {
      const f = fixture(), attempt = await f.h.reserve();
      if (rollback) { f.h.controls.failDuringOutbox = true; await f.h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); }
      assert.equal((await f.kickoff.afterSentCommit({ attemptId: attempt.id }, deliverySession)).status, "blocked");
      assert.equal(f.tasks.length, 0); assert.equal(f.h.sheets.appends, 0);
    }
  });
  it("排程未執行仍維持 pending；受保護的重觸發只處理④", async () => {
    const f = fixture(), { attempt } = await f.h.send(), request = { attemptId: attempt.id };
    assert.equal((await f.kickoff.afterSentCommit(request, deliverySession)).status, "scheduled");
    assert.equal(f.h.jobs.get(attempt.id)!.persistedState, "pending"); assert.equal(f.h.sheets.appends, 0);
    assert.equal((await f.kickoff.retryWriteback(request, deliverySession)).status, "scheduled");
    await f.tasks[1](); await f.tasks[0]();
    assert.equal(f.h.sheets.appends, 1); assert.equal(f.h.gmailRequests.length, 1);
    assert.equal(f.h.jobs.get(attempt.id)!.persistedState, "complete");
  });
  it("重複排程與並發執行依 Store claim，只有一次 append", async () => {
    const f = fixture(), { attempt } = await f.h.send(), request = { attemptId: attempt.id };
    await Promise.all(Array.from({ length: 4 }, () => f.kickoff.afterSentCommit(request, deliverySession)));
    await Promise.all(f.tasks.map(task => task()));
    assert.equal(f.h.sheets.appends, 1); assert.equal(f.h.table.length, 3); assert.equal(f.h.gmailRequests.length, 1);
    assert.equal((await f.kickoff.retryWriteback(request, deliverySession)).status, "complete");
  });
  it("scheduler 拋錯不丟失 pending，也不重寄；原始例外不回傳", async () => {
    const f = fixture(), { attempt } = await f.h.send();
    const kickoff = createMailWritebackKickoff({ ...f.deps, schedule: () => { throw new Error("private token"); } });
    assert.deepEqual(await kickoff.afterSentCommit({ attemptId: attempt.id }, deliverySession), { status: "pending", code: "unavailable" });
    assert.equal(f.h.jobs.get(attempt.id)!.persistedState, "pending"); assert.equal(f.h.gmailRequests.length, 1);
  });
  it("beginAppend 後 worker 中斷／lease 到期，重觸發只核對，缺列保存 needs_review", async () => {
    const f = fixture(), { attempt } = await f.h.send(), request = { attemptId: attempt.id };
    f.h.controls.failAfterBegin = true; f.h.controls.failFinish = true;
    await f.kickoff.afterSentCommit(request, deliverySession); await f.tasks[0]();
    assert.equal(f.h.jobs.get(attempt.id)!.started, true); assert.equal(f.h.sheets.appends, 0);
    f.h.expireClaim(attempt.id); f.h.controls.failAfterBegin = false; f.h.controls.failFinish = false;
    await f.kickoff.retryWriteback(request, deliverySession); await f.tasks[1]();
    assert.equal(f.h.sheets.appends, 0); assert.equal(f.h.jobs.get(attempt.id)!.persistedState, "needs_review");
    assert.equal((await f.kickoff.afterSentCommit(request, deliverySession)).status, "needs_review");
    assert.equal(f.h.state.attempts.get(attempt.id)!.record.status, "sent");
  });
  it("append 已成功但回應不明，管理核對只讀回原列，不再次 append", async () => {
    const f = fixture(), { attempt } = await f.h.send(), request = { attemptId: attempt.id };
    f.h.sheets.mode = "timeout_after";
    await f.kickoff.afterSentCommit(request, deliverySession); await f.tasks[0]();
    assert.equal(f.h.jobs.get(attempt.id)!.persistedState, "needs_review");
    await f.kickoff.retryWriteback(request, deliverySession); await f.tasks[1]();
    assert.equal(f.h.sheets.appends, 1); assert.equal(f.h.jobs.get(attempt.id)!.persistedState, "complete");
    assert.equal(f.h.gmailRequests.length, 1);
  });
  it("跨社團／失效 Session／自報 clubId 無法排程或取得 Token", async () => {
    const f = fixture(), { attempt } = await f.h.send(), before = f.h.tokenCalls.length;
    assert.equal((await f.kickoff.retryWriteback({ attemptId: attempt.id }, deliveryForeignSession)).status, "blocked");
    assert.equal((await f.kickoff.retryWriteback(Object.assign({ attemptId: attempt.id }, { clubId: "club-b" }), deliverySession)).status, "blocked");
    f.h.state.sessions.get(deliverySession.sessionId)!.active = false;
    assert.equal((await f.kickoff.afterSentCommit({ attemptId: attempt.id }, deliverySession)).status, "blocked");
    assert.equal(f.tasks.length, 0); assert.equal(f.h.tokenCalls.length, before);
  });
  it("排程後撤權在實際 claim 時仍阻擋；callback 失敗不自動重跑", async () => {
    const f = fixture(), { attempt } = await f.h.send();
    await f.kickoff.afterSentCommit({ attemptId: attempt.id }, deliverySession);
    f.h.state.sessions.get(deliverySession.sessionId)!.active = false; await f.tasks[0]();
    assert.equal(f.reports[0].status, "blocked"); assert.equal(f.h.sheets.appends, 0);
  });
});
