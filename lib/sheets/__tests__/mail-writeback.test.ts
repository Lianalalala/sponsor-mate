import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { deliveryHarness, deliverySession, deliveryForeignSession } from "../../mail-send/__tests__/helpers/delivery-fixture.ts";
import { MAIL_COLUMNS, SHEET_NAMES } from "../schema.ts";
import { mapSentMailRow, MailRowError } from "../mail-row.ts";
import { createGoogleMailWritebackWorker, createMailWritebackWorker } from "../mail-writeback.ts";
import type { SentMailSnapshot } from "../mail-writeback-contract.ts";
import { RECORD_COLUMNS } from "../../washing/write-plan.ts";

const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error("禁止真實 HTTP"); }; });
after(() => { globalThis.fetch = originalFetch; });

describe("④正式 25 欄 Mapper（可信持久化 sent 才能使用）", () => {
  it("依唯一 MAIL_COLUMNS 完整映射，不改核准版本旨文、不放完整正文", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send();
    const snapshot = h.jobs.get(attempt.id)!.snapshot;
    const row = mapSentMailRow(snapshot);
    assert.equal(SHEET_NAMES.mails, "4. 信件紀錄"); assert.equal(MAIL_COLUMNS.length, 25); assert.equal(row.length, 25);
    assert.deepEqual(row, [snapshot.mailId, "fixture-record-a", "event-a", "寄出", "首次邀約", h.mail.draft.to[0],
      h.mail.draft.subject, "虛構合作邀約摘要", "fixture-controlled-version-ref", "虛構企劃書.pdf", "fixture-proposal", "v1",
      "已核准", snapshot.attempt.binding.sha256, "fixture-reviewer-club-a", "2026-12-11T11:01:00+08:00", "成功", snapshot.sentAt,
      "fixture-api-message-id", "", "fixture-sender-club-a", "fixture-author", "2026-12-11T10:00:00+08:00", "fixture-sender-club-a", snapshot.updatedAt]);
    assert.ok(MAIL_COLUMNS.includes("核准版本旨文")); assert.ok(!row.includes(h.mail.draft.body)); assert.ok(Object.isFrozen(row));
  });
  for (const status of ["sending", "failed", "unknown"] as const) {
    it(`${status} 即使附上 API ID 也不能映射成功證據`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send(); const s = h.jobs.get(attempt.id)!.snapshot;
      assert.throws(() => mapSentMailRow({ ...s, attempt: { ...s.attempt, status } }), MailRowError);
    });
  }
  it("人工 confirmed_sent 不能冒充 API 成功", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const s = h.jobs.get(attempt.id)!.snapshot;
    assert.throws(() => mapSentMailRow({ ...s, attempt: { ...s.attempt, resolution: {
      by: "fixture-lead", at: s.sentAt, conclusion: "confirmed_sent",
    } } }), MailRowError);
  });
  it("人工 sent 缺API證據的工作不可偽造ID回寫，保存 needs_review 且不改 sent", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const job = h.jobs.get(attempt.id)!;
    job.snapshot = { ...job.snapshot, attempt: { ...job.snapshot.attempt, gmailMessageId: null,
      resolution: { by: "fixture-lead", at: job.snapshot.sentAt, conclusion: "confirmed_sent" } } };
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "conflict");
    assert.equal(job.persistedState, "needs_review"); assert.equal(h.sheets.appends, 0);
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sent"); assert.equal(h.gmailRequests.length, 1);
  });
  for (const field of ["clubId", "vendorId", "eventId", "recordId"] as const) {
    it(`往來關聯 ${field} 不符時停止`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send(); const s = h.jobs.get(attempt.id)!.snapshot;
      const relation = { ...s.relation, [field]: field === "recordId" ? "" : "foreign" };
      assert.throws(() => mapSentMailRow({ ...s, relation }), MailRowError);
    });
  }
  it("缺少完整內容參照不能虛構 Drive 留底，也不產生成功列", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const s = h.jobs.get(attempt.id)!.snapshot;
    assert.throws(() => mapSentMailRow({ ...s, contentVersion: null }), (error: unknown) => error instanceof MailRowError && error.code === "missing_reference");
    assert.throws(() => mapSentMailRow({ ...s, contentVersion: { ...s.contentVersion!, sha256: "0".repeat(64) } }), MailRowError);
  });
  it("正文或核准版被替換、Gmail ID／execution version 不符均停止", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const s = h.jobs.get(attempt.id)!.snapshot;
    const bad: SentMailSnapshot[] = [
      { ...s, draft: { ...s.draft, body: "tampered" } },
      { ...s, evidence: { kind: "gmail_sent", gmailMessageId: "different-api-id" } },
      { ...s, execution: { ...s.execution, version: 999 } },
      { ...s, sentAt: "not-time" },
      { ...s, attachmentVersions: [] },
    ];
    for (const snapshot of bad) assert.throws(() => mapSentMailRow(snapshot), MailRowError);
  });
});

describe("④寫回工作與 Gmail 分離（Fake 持久化契約，非 Neon E2E）", () => {
  it("Gmail → sent → pending → 回寫成功；重複處理不新增第二列", async () => {
    const h = deliveryHarness(); const { attempt, result } = await h.send(); assert.ok(result.ok);
    assert.equal(result.value.status, "sent"); assert.equal(h.table.length, 2);
    assert.deepEqual(await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession), { status: "complete" });
    assert.deepEqual(await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession), { status: "complete" });
    assert.equal(h.sheets.appends, 1); assert.equal(h.table.length, 3); assert.equal(h.gmailRequests.length, 1);
    assert.equal(h.jobs.get(attempt.id)!.outcome.status, "complete");
    assert.ok(h.tokenCalls.every(clubId => clubId === "club-a"));
    assert.ok(h.sheets.connections.every(id => id === "fixture-sheet-club-a"));
  });
  it("跨社團 Session 不能借用 Sheet 或社團 Token", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const tokenCalls = h.tokenCalls.length;
    const result = await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliveryForeignSession);
    assert.deepEqual(result, { status: "blocked", code: "access_denied" });
    assert.equal(h.tokenCalls.length, tokenCalls); assert.equal(h.sheets.appends, 0); assert.equal(h.sheets.reads, 0);
  });
  it("DAL 的 Sheet 社團或 spreadsheetId 綁定不符時不建立 Transport", async () => {
    for (const tamper of ["club", "sheet"] as const) {
      const h = deliveryHarness(); const { attempt } = await h.send();
      const store = { ...h.writebackStore, async claim(...args: Parameters<typeof h.writebackStore.claim>) {
        const r = await h.writebackStore.claim(...args);
        if (r.status === "claimed") return { ...r, value: { ...r.value, sheet: { ...r.value.sheet,
          ...(tamper === "club" ? { clubId: "club-b" } : { spreadsheetId: "foreign-sheet" }) } } };
        return r;
      } };
      const worker = createMailWritebackWorker({ store, getAccessToken: h.deps.getAccessToken, getSpreadsheetId: h.getSpreadsheetId, makeTransport: h.makeTransport });
      assert.equal((await worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "conflict");
      assert.equal(h.sheets.connections.length, 0);
    }
  });
  it("失效 Session 或沒有已持久化 sent 工作時不回寫", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "blocked");
    h.state.sessions.get(deliverySession.sessionId)!.active = false;
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "blocked");
    assert.equal(h.sheets.appends, 0);
  });
  for (const damage of ["absent", "duplicate", "vendor", "event", "headers"] as const) {
    it(`可信 Sheet 的③關聯 ${damage} 時不回寫④，也不修改③`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send();
      if (damage === "absent") h.recordsTable.pop();
      if (damage === "duplicate") h.recordsTable.push([...h.recordsTable[2]]);
      if (damage === "vendor") h.recordsTable[2][RECORD_COLUMNS.indexOf("廠商ID")] = "other-vendor";
      if (damage === "event") h.recordsTable[2][RECORD_COLUMNS.indexOf("活動ID")] = "other-event";
      if (damage === "headers") h.recordsTable[0].reverse();
      const prior = structuredClone(h.recordsTable);
      assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "conflict");
      assert.equal(h.sheets.appends, 0); assert.deepEqual(h.recordsTable, prior);
    });
  }
  it("兩個 worker 並發最多一筆 append（同一 Fake Store，不冒充跨程序 SQL）", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send();
    const second = createMailWritebackWorker({ store: h.writebackStore, getAccessToken: h.deps.getAccessToken, getSpreadsheetId: h.getSpreadsheetId, makeTransport: h.makeTransport });
    const results = await Promise.all([h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession),
      second.writeSentAttempt({ attemptId: attempt.id }, deliverySession)]);
    assert.equal(results.filter(r => r.status === "complete").length, 1); assert.equal(h.sheets.appends, 1); assert.equal(h.table.length, 3);
  });
  for (const damage of ["rename", "reorder", "extra", "missing"] as const) {
    it(`完整標題 ${damage} 時拒絕，不忽略第 25 欄或額外欄`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send();
      if (damage === "rename") h.table[0][13] = "核准版本指紋";
      if (damage === "reorder") [h.table[0][0], h.table[0][1]] = [h.table[0][1], h.table[0][0]];
      if (damage === "extra") h.table[0].push("extra");
      if (damage === "missing") h.table[0].pop();
      assert.deepEqual(await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession), { status: "conflict", code: "schema_mismatch" });
      assert.equal(h.sheets.appends, 0); assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sent");
    });
  }
  it("既有相同信件 ID 與完整結果視為已完成", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); h.table.push([...mapSentMailRow(h.jobs.get(attempt.id)!.snapshot)]);
    assert.deepEqual(await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession), { status: "complete" });
    assert.equal(h.sheets.appends, 0);
  });
  for (const duplicate of [false, true]) {
    it(`既有信件 ${duplicate ? "重複兩列" : "ID 相同但結果衝突"} 時停止`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send(); const row = [...mapSentMailRow(h.jobs.get(attempt.id)!.snapshot)];
      if (!duplicate) row[18] = "different-api-id";
      h.table.push(row); if (duplicate) h.table.push([...row]);
      assert.deepEqual(await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession), { status: "conflict", code: "row_conflict" });
      assert.equal(h.sheets.appends, 0); assert.equal(h.gmailRequests.length, 1);
    });
  }
  for (const mode of ["timeout_after", "5xx_after", "incomplete", "bad_range"] as const) {
    it(`Sheets ${mode} 後只讀回確認，不再次 append`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send(); h.sheets.mode = mode;
      const request = { attemptId: attempt.id };
      assert.equal((await h.worker.writeSentAttempt(request, deliverySession)).status, "unknown");
      assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sent");
      assert.equal((await h.worker.writeSentAttempt(request, deliverySession)).status, "complete");
      assert.equal(h.sheets.appends, 1); assert.equal(h.table.length, 3); assert.equal(h.gmailRequests.length, 1);
    });
  }
  it("逾時後尚無列：多次重新讀取仍 unknown，不能以查無資料解除寫入記號", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); h.sheets.mode = "timeout_before";
    for (let i = 0; i < 3; i++) assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
    assert.equal(h.sheets.appends, 1); assert.equal(h.table.length, 2); assert.equal(h.gmailRequests.length, 1);
  });
  it("缺少內容版本參照維持 pending；補齊後只回寫、不重寄", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const job = h.jobs.get(attempt.id)!;
    const reference = job.snapshot.contentVersion; job.snapshot = { ...job.snapshot, contentVersion: null };
    assert.deepEqual(await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession), { status: "pending", code: "missing_reference" });
    assert.equal(h.sheets.appends, 0); assert.equal(h.sheets.reads, 0); assert.equal(job.started, false);
    job.snapshot = { ...job.snapshot, contentVersion: reference };
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "complete");
    assert.equal(h.gmailRequests.length, 1);
  });
  it("beginAppend commit 回應不明不呼叫 Sheets，也不能重授 append", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); h.controls.failAfterBegin = true;
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
    assert.equal(h.jobs.get(attempt.id)!.started, true); assert.equal(h.sheets.appends, 0);
    h.controls.failAfterBegin = false;
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
    assert.equal(h.sheets.appends, 0);
  });
  it("beginAppend 被拒絕時不寫入", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); h.controls.denyBegin = true;
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
    assert.equal(h.sheets.appends, 0);
  });
  it("append 後 finish 保存失敗，claim 過期也只能讀回確認", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); h.controls.failFinish = true;
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
    assert.equal(h.sheets.appends, 1); h.expireClaim(attempt.id); h.controls.failFinish = false;
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "complete");
    assert.equal(h.sheets.appends, 1); assert.equal(h.gmailRequests.length, 1);
  });
  it("舊 claim 的條件更新不能覆寫新 claim，已開始的工作只能 reconcile", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send();
    const first = await h.writebackStore.claim({ attemptId: attempt.id }, deliverySession); assert.equal(first.status, "claimed");
    assert.ok(first.status === "claimed"); assert.equal(await h.writebackStore.beginAppend(first.value.execution, "a".repeat(64)), true);
    h.expireClaim(attempt.id);
    const next = await h.writebackStore.claim({ attemptId: attempt.id }, deliverySession); assert.ok(next.status === "claimed");
    assert.equal(next.value.action, "reconcile_only");
    assert.equal(await h.writebackStore.beginAppend(next.value.execution, "a".repeat(64)), false);
    assert.equal(await h.writebackStore.finish(first.value.execution, { status: "complete" }), false);
  });
  it("原 append 遲到完成：新 worker 查無資料也不能送第二筆", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send();
    let started!: () => void; let release!: () => void;
    const begun = new Promise<void>(resolve => { started = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const firstWorker = createMailWritebackWorker({ store: h.writebackStore, getAccessToken: h.deps.getAccessToken, getSpreadsheetId: h.getSpreadsheetId,
      makeTransport(connection) {
        const client = h.makeTransport(connection);
        return { ...client, async appendRows(...args) { started(); await gate; return client.appendRows(...args); } };
      } });
    const running = firstWorker.writeSentAttempt({ attemptId: attempt.id }, deliverySession);
    await begun; h.expireClaim(attempt.id);
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
    assert.equal(h.sheets.appends, 0);
    release(); assert.equal((await running).status, "unknown");
    assert.equal((await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "complete");
    assert.equal(h.sheets.appends, 1); assert.equal(h.table.length, 3); assert.equal(h.gmailRequests.length, 1);
  });
  it("寫前讀取失敗保留 pending，錯誤回傳只有固定代碼", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); h.sheets.failRead = true;
    const result = await h.worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession);
    assert.deepEqual(result, { status: "pending", code: "unavailable" });
    assert.ok(!JSON.stringify(result).includes(h.mail.draft.body)); assert.equal(h.sheets.appends, 0);
    assert.equal(h.state.attempts.get(attempt.id)!.record.status, "sent");
  });
  it("正式 Transport 使用可信 Sheet、完整分頁讀取、RAW 並自第三列寫入", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send(); const job = h.jobs.get(attempt.id)!;
    job.snapshot = { ...job.snapshot, summary: '=HYPERLINK("https://example.invalid", "fixture")' };
    let appends = 0;
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://sheets.googleapis.com");
      assert.equal(new Headers(init!.headers).get("Authorization"), "Bearer fixture-token-club-a");
      assert.ok(url.pathname.includes("/fixture-sheet-club-a/values/"));
      if (init!.method === "POST") {
        appends++; assert.equal(url.searchParams.get("valueInputOption"), "RAW");
        assert.equal(decodeURIComponent(url.pathname.split("/values/")[1]), "'4. 信件紀錄'!A3:Y:append");
        const body = JSON.parse(String(init!.body)); assert.equal(body.values[0].length, 25);
        assert.equal(body.values[0][7], job.snapshot.summary); h.table.push(body.values[0]);
        return Response.json({ spreadsheetId: "fixture-sheet-club-a", updates: { updatedRange: "'4. 信件紀錄'!A3:Y3", updatedRows: 1 } });
      }
      const range = decodeURIComponent(url.pathname.split("/values/")[1]);
      assert.ok(["'3. 往來紀錄'", "'4. 信件紀錄'"].includes(range));
      return Response.json({ range, values: range === "'3. 往來紀錄'" ? h.recordsTable : h.table });
    };
    const worker = createGoogleMailWritebackWorker({ store: h.writebackStore, getAccessToken: h.deps.getAccessToken, getSpreadsheetId: h.getSpreadsheetId, fetcher });
    assert.equal((await worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "complete");
    assert.equal(appends, 1); assert.equal(h.gmailRequests.length, 1);
  });
  for (const response of ["503", "incomplete", "wrong_sheet"] as const) {
    it(`正式 Sheets HTTP ${response} 回應不明，重讀後完成且只送一次 append`, async () => {
      const h = deliveryHarness(); const { attempt } = await h.send(); let posts = 0;
      const fetcher: typeof fetch = async (input, init) => {
        const range = decodeURIComponent(new URL(String(input)).pathname.split("/values/")[1]);
        if (init!.method === "POST") {
          posts++; h.table.push(...JSON.parse(String(init!.body)).values);
          if (response === "503") return Response.json({}, { status: 503 });
          return Response.json(response === "incomplete" ? {} : { spreadsheetId: "other-sheet",
            updates: { updatedRange: "'4. 信件紀錄'!A3:Y3", updatedRows: 1 } });
        }
        return Response.json({ range, values: range === "'3. 往來紀錄'" ? h.recordsTable : h.table });
      };
      const worker = createGoogleMailWritebackWorker({ store: h.writebackStore, getAccessToken: h.deps.getAccessToken, getSpreadsheetId: h.getSpreadsheetId, fetcher });
      assert.equal((await worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "unknown");
      assert.equal((await worker.writeSentAttempt({ attemptId: attempt.id }, deliverySession)).status, "complete");
      assert.equal(posts, 1); assert.equal(h.gmailRequests.length, 1);
    });
  }
});
