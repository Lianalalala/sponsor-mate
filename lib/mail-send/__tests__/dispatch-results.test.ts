import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ClubTokenError, createClubTokenProvider, isInvalidGrantTokenFailure } from "../../club-connect/access-token.ts";
import { bindingFor, encryptSecret } from "../../crypto/secret-box.ts";
import { mapSentMailRow } from "../../sheets/mail-row.ts";
import { createGoogleMailWritebackWorker, createMailWritebackWorker } from "../../sheets/mail-writeback.ts";
import { createRegisteredGmailAdapter } from "../gmail-adapter.ts";
import { preDispatchNotSentEvidence } from "../result-checks.ts";
import { deliveryHarness, deliverySession, deliveryForeignSession, type DeliveryHarness } from "./helpers/delivery-fixture.ts";

const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error("No live HTTP in offline tests"); }; });
after(() => { globalThis.fetch = originalFetch; });

function tokenProvider(mode: "invalid_grant" | "timeout" | "5xx" | "stored_revoked", clubId = "club-a") {
  const key = Buffer.alloc(32, 9);
  let calls = 0;
  const provider = createClubTokenProvider({ key, clientId: "offline-client", clientSecret: "offline-placeholder",
    now: () => Date.parse("2026-12-11T12:00:00+08:00"),
    store: {
      async read(club) { assert.equal(club, clubId); return mode === "stored_revoked"
        ? { encryptedRefreshToken: null, revokedAt: new Date() }
        : { encryptedRefreshToken: encryptSecret("offline-refresh", key, bindingFor("club_refresh_token", club)), revokedAt: null }; },
      async markRefreshed() { assert.fail("No successful token refresh expected"); },
      async markRevoked(club) { assert.equal(club, clubId); return true; },
    },
    fetcher: async (url, init) => {
      calls++; assert.equal(String(url), "https://oauth2.googleapis.com/token"); assert.equal(init?.method, "POST");
      if (mode === "timeout") throw Object.assign(new Error("offline OAuth timeout"), { name: "TimeoutError" });
      return Response.json({ error: "invalid_grant", error_description: "offline private response" }, { status: mode === "5xx" ? 503 : 400 });
    },
  });
  return { provider, calls: () => calls };
}
async function lateDispatch(h: DeliveryHarness) {
  let release!: (response: Response) => void, entered!: () => void;
  const arrived = new Promise<void>(resolve => { entered = resolve; });
  h.gmail.respond = () => { entered(); return new Promise<Response>(resolve => { release = resolve; }); };
  const attempt = await h.reserve();
  const sending = h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
  await arrived;
  const original = h.state.attempts.get(attempt.id)!.dispatch!;
  h.state.at = "2026-12-11T12:05:01+08:00";
  const recovered = await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, deliverySession);
  assert.ok(recovered.ok); assert.equal(recovered.value.status, "unknown");
  assert.ok(recovered.value.version > original.executionVersion);
  return { attempt, sending, release, original };
}

describe("D-033 OAuth 寄前失敗、雙交易及遲到成功（全離線）", () => {
  it("真實 Provider 分類的 invalid_grant＋HTTP零呼叫→failed，不偽造 Gmail 4xx", async () => {
    const h = deliveryHarness(), tokens = tokenProvider("invalid_grant"), attempt = await h.reserve();
    const adapter = createRegisteredGmailAdapter({ ...h.deps, getAccessToken: club => tokens.provider.getAccessToken(club) });
    const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.ok(result.ok); assert.equal(result.value.status, "failed");
    assert.equal(tokens.calls(), 1); assert.equal(h.gmailRequests.length, 0); assert.equal(h.jobs.size, 0);
    assert.equal(h.state.attempts.get(attempt.id)!.dispatch!.httpStarted, false);
    assert.equal(h.state.verifiedRejections.size, 0, "不使用 GmailNotSentEvidence");
    await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(tokens.calls(), 1); assert.equal(h.gmailRequests.length, 0);
  });
  for (const mode of ["timeout", "5xx", "stored_revoked"] as const) {
    it(`Token ${mode} 不假冒明確 invalid_grant，保守 unknown／不重寄`, async () => {
      const h = deliveryHarness(), tokens = tokenProvider(mode), attempt = await h.reserve();
      const adapter = createRegisteredGmailAdapter({ ...h.deps, getAccessToken: club => tokens.provider.getAccessToken(club) });
      const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
      assert.ok(result.ok); assert.equal(result.value.status, "unknown");
      assert.equal(h.gmailRequests.length, 0); assert.equal(h.jobs.size, 0);
      await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); assert.equal(h.gmailRequests.length, 0);
    });
  }
  it("任意 new revoked、JSON或外社團錯誤沒有可信來源", async () => {
    assert.equal(isInvalidGrantTokenFailure(new ClubTokenError("revoked"), "club-a"), false);
    const h = deliveryHarness(), attempt = await h.reserve();
    const dispatch = await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, deliverySession); assert.ok(dispatch.ok);
    const tokens = tokenProvider("invalid_grant", "club-b");
    let error: unknown; try { await tokens.provider.getAccessToken("club-b"); } catch (caught) { error = caught; }
    assert.equal(preDispatchNotSentEvidence(dispatch.value.execution, error), null);
    // @ts-expect-error 前端 JSON 無法產生 live 品牌／獨立的 WeakMap 證據。
    const rejected = await h.store.markSendPreDispatchFailed(dispatch.value.execution, { kind: "pre_dispatch_not_sent", reason: "oauth_invalid_grant" });
    assert.ok(!rejected.ok); assert.equal(rejected.code, "evidence_invalid");
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "unknown");
  });
  it("即使有 live invalid_grant 證據，HTTP已開始仍不能標 failed", async () => {
    const h = deliveryHarness(), attempt = await h.reserve();
    const dispatch = await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, deliverySession); assert.ok(dispatch.ok);
    const tokens = tokenProvider("invalid_grant");
    let error: unknown; try { await tokens.provider.getAccessToken("club-a"); } catch (caught) { error = caught; }
    const proof = preDispatchNotSentEvidence(dispatch.value.execution, error); assert.ok(proof);
    assert.ok((await h.store.beginGmailHttp(dispatch.value.execution, deliverySession)).ok);
    const result = await h.store.markSendPreDispatchFailed(dispatch.value.execution, proof);
    assert.ok(!result.ok); assert.equal(result.code, "evidence_invalid");
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "unknown");
  });
  it("live寄前證據的原execution版本不可更換，clone或重建證據也不能被接受", async () => {
    for (const mode of ["version", "clone"] as const) {
      const h = deliveryHarness(), attempt = await h.reserve();
      const taken = await h.store.takeSendAttemptForDispatch({ attemptId: attempt.id }, deliverySession); assert.ok(taken.ok);
      const tokens = tokenProvider("invalid_grant"); let error: unknown;
      try { await tokens.provider.getAccessToken("club-a"); } catch (caught) { error = caught; }
      const execution = taken.value.execution;
      const proof = preDispatchNotSentEvidence(mode === "version" ? { ...execution, version: execution.version + 1 } : execution, error); assert.ok(proof);
      const result = await h.store.markSendPreDispatchFailed(execution, mode === "clone" ? structuredClone(proof) : proof);
      assert.ok(!result.ok); assert.equal(result.code, "evidence_invalid"); assert.equal(h.gmailRequests.length, 0);
    }
  });
  it("兩個社團並行寄送仍只取得各自Token與寄件身分", async () => {
    const h = deliveryHarness(), a = await h.reserve();
    const b = await h.store.reserveSendAttempt({ requestId: "offline-b", draftId: "draft-b", expectedRevision: "draft-v1" }, deliveryForeignSession); assert.ok(b.ok);
    const results = await Promise.all([
      h.adapter.sendRegisteredAttempt({ attemptId: a.id }, deliverySession),
      h.adapter.sendRegisteredAttempt({ attemptId: b.value.id }, deliveryForeignSession),
    ]);
    assert.ok(results.every(r => r.ok && r.value.status === "sent"));
    assert.deepEqual([...h.tokenCalls].sort(), ["club-a", "club-b"]);
    for (const request of h.gmailRequests) {
      const raw = Buffer.from(JSON.parse(String(request.init!.body)).raw, "base64url").toString("utf8");
      const club = raw.includes("From: sender-club-a@example.invalid") ? "club-a" : "club-b";
      assert.ok(raw.includes(`From: sender-${club}@example.invalid`));
      assert.equal(new Headers(request.init!.headers).get("Authorization"), `Bearer fixture-token-${club}`);
    }
  });
  it("Gmail HTTP已開始後逾時→unknown，不能重新Dispatch", async () => {
    const h = deliveryHarness(); h.gmail.respond = async () => { throw Object.assign(new Error("offline"), { name: "TimeoutError" }); };
    const { attempt, result } = await h.send(); assert.ok(result.ok); assert.equal(result.value.status, "unknown");
    assert.equal(h.state.attempts.get(attempt.id)!.dispatch!.httpStarted, true);
    await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); assert.equal(h.gmailRequests.length, 1);
  });
  it("交易B準備outbox失敗時 sent不提交；五分鐘後 unknown，仍不重寄", async () => {
    const h = deliveryHarness(); h.controls.failDuringOutbox = true;
    const { attempt, result } = await h.send(); assert.ok(!result.ok);
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sending"); assert.equal(h.jobs.size, 0);
    h.state.at = "2026-12-11T12:05:01+08:00";
    assert.ok((await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, deliverySession)).ok);
    await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); assert.equal(h.gmailRequests.length, 1);
  });
  it("交易B提交回應不明時 sent與唯一outbox都已保存，不能再次Gmail", async () => {
    const h = deliveryHarness(); h.controls.failAfterSent = true;
    const { attempt, result } = await h.send(); assert.ok(!result.ok);
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sent"); assert.equal(h.jobs.size, 1);
    await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); assert.equal(h.gmailRequests.length, 1);
  });
  it("逾時恢復改變version後，原次遲到成功可unknown→sent並產生可寫回snapshot", async () => {
    const h = deliveryHarness(), late = await lateDispatch(h);
    late.release(Response.json({ id: "original-late-api-id" }));
    const result = await late.sending; assert.ok(result.ok); assert.equal(result.value.status, "sent");
    const snapshot = h.jobs.get(late.attempt.id)!.snapshot;
    assert.equal(snapshot.execution.version, late.original.executionVersion);
    assert.equal(snapshot.dispatch.resultVersion, result.value.version);
    assert.equal(result.value.version, late.original.executionVersion + 2);
    assert.ok(mapSentMailRow(snapshot).includes("original-late-api-id"));
    assert.equal((await h.worker.writeSentAttempt({ attemptId: late.attempt.id }, deliverySession)).status, "complete");
    assert.equal(h.gmailRequests.length, 1); assert.equal(h.jobs.size, 1);
  });
  for (const conclusion of ["confirmed_sent", "confirmed_not_sent"] as const) {
    it(`已有人工 ${conclusion} 時不覆寫，保存衝突事件且不建outbox`, async () => {
      const h = deliveryHarness(), late = await lateDispatch(h);
      const resolved = await h.store.resolveUnknownAttempt({ attemptId: late.attempt.id, conclusion }, deliverySession); assert.ok(resolved.ok);
      late.release(Response.json({ id: "late-after-manual" }));
      const result = await late.sending; assert.ok(!result.ok); assert.equal(result.code, "resolution_conflict");
      assert.deepEqual(h.state.attempts.get(late.attempt.id)!.record, resolved.value);
      assert.equal(h.state.conflicts?.length, 1); assert.equal(h.jobs.size, 0); assert.equal(h.gmailRequests.length, 1);
    });
  }
  it("重複成功回應不增加版本或第二筆outbox；錯誤 execution／原version 仍拒絕", async () => {
    const h = deliveryHarness(), { attempt, result } = await h.send(); assert.ok(result.ok);
    const execution = h.jobs.get(attempt.id)!.snapshot.execution;
    const duplicate = await h.store.markSendSent(execution, { kind: "gmail_sent", gmailMessageId: "fixture-api-message-id" });
    assert.ok(duplicate.ok); assert.equal(duplicate.value.version, result.value.version); assert.equal(h.jobs.size, 1);
    for (const wrong of [{ ...execution, version: execution.version + 1 }, { ...execution, executionId: "wrong" }, { ...execution, clubId: "club-b" }]) {
      assert.ok(!(await h.store.markSendSent(wrong, { kind: "gmail_sent", gmailMessageId: "fixture-api-message-id" })).ok);
    }
  });
  it("unknown的任意額外version修改不能冒充合法恢復，舊worker結果被拒絕", async () => {
    const h = deliveryHarness(), late = await lateDispatch(h), item = h.state.attempts.get(late.attempt.id)!;
    item.record = { ...item.record, version: item.record.version + 1 };
    late.release(Response.json({ id: "stale-worker-id" }));
    assert.ok(!(await late.sending).ok); assert.equal(item.record.status, "unknown"); assert.equal(h.jobs.size, 0);
  });
  it("beginGmailHttp提交不明時零HTTP，且禁止第二次begin", async () => {
    const h = deliveryHarness(), attempt = await h.reserve();
    const store = { ...h.store, async beginGmailHttp(...args: Parameters<typeof h.store.beginGmailHttp>) {
      const result = await h.store.beginGmailHttp(...args); assert.ok(result.ok); throw new Error("offline ambiguous commit");
    } };
    await createRegisteredGmailAdapter({ ...h.deps, store }).sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(h.gmailRequests.length, 0); assert.equal(h.state.attempts.get(attempt.id)!.dispatch!.httpStarted, true);
    await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession); assert.equal(h.gmailRequests.length, 0);
  });
});

describe("④注入綁定重新核對", () => {
  for (const binding of [null, "fixture-sheet-club-b"] as const) {
    it(`持久化outbox與目前綁定 ${binding} 不符時停止，零Token／Sheets HTTP`, async () => {
      const h = deliveryHarness(), { attempt } = await h.send(); h.tokenCalls.length = 0;
      h.sheetBindings.set("club-a", binding);
      const result = await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession);
      assert.equal(result.status, "conflict"); assert.equal(result.code, "binding_conflict");
      assert.equal(h.sheets.connections.length, 0); assert.equal(h.tokenCalls.length, 0); assert.equal(h.sheets.appends, 0);
    });
  }
  it("讀完標題後綁定改變，append前仍須停止，不借用其他社團Token／Sheet", async () => {
    const h = deliveryHarness(), { attempt } = await h.send();
    const worker = createMailWritebackWorker({ store: h.writebackStore, getAccessToken: h.deps.getAccessToken,
      getSpreadsheetId: h.getSpreadsheetId, makeTransport(connection) {
        const client = h.makeTransport(connection);
        return { ...client, async readValues(range) {
          const result = await client.readValues(range);
          if (range === "'4. 信件紀錄'") h.sheetBindings.set("club-a", "fixture-sheet-club-b");
          return result;
        } };
      },
    });
    assert.equal((await worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "conflict");
    assert.equal(h.sheets.appends, 0); assert.ok(h.tokenCalls.every(club => club === "club-a"));
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sent");
  });
  it("reserve／begin／sent交易均已退出後才呼叫Gmail", async () => {
    const h = deliveryHarness(); let calls = 0;
    h.gmail.respond = async () => { calls++; assert.equal(h.state.inTransaction, false); return Response.json({ id: "outside-transaction" }); };
    const { result } = await h.send(); assert.ok(result.ok); assert.equal(calls, 1);
  });
  it("等待Token期間綁定改變也不能發出Sheets HTTP，Transport包裝錯誤不會遺失衝突分類", async () => {
    const h = deliveryHarness(), { attempt } = await h.send(); let http = 0;
    const worker = createGoogleMailWritebackWorker({ store: h.writebackStore, getSpreadsheetId: h.getSpreadsheetId,
      async getAccessToken(club) { assert.equal(club, "club-a"); h.sheetBindings.set(club, "fixture-sheet-club-b"); return "offline-placeholder"; },
      fetcher: async () => { http++; assert.fail("不可把Token等待前的過期綁定送到Google"); },
    });
    const result = await worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(result.status, "conflict"); assert.equal(result.code, "binding_conflict"); assert.equal(http, 0);
  });
});
