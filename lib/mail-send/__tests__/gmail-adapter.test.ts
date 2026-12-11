import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRegisteredGmailAdapter } from "../gmail-adapter.ts";
import { buildMailMime, MailMimeError } from "../mime.ts";
import { deliveryHarness, deliverySession, deliveryForeignSession, fixtureBytes, type DeliveryHarness } from "./helpers/delivery-fixture.ts";

const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error("禁止真實 HTTP"); }; });
after(() => { globalThis.fetch = originalFetch; });
const readMime = (h: DeliveryHarness) => Buffer.from(JSON.parse(String(h.gmailRequests[0].init!.body)).raw, "base64url").toString("utf8");
const mimeInput = (h: DeliveryHarness) => ({ draft: h.mail.draft, from: "sender@example.invalid",
  messageIdHeader: "<fixture@example.invalid>", date: "Fri, 11 Dec 2026 04:00:00 GMT", attachments: h.attachments });

describe("Gmail 單次 Dispatch Adapter（完全離線）", () => {
  it("沒有取得 Dispatch 不取得 Token、不發送 HTTP", async () => {
    const h = deliveryHarness();
    const result = await h.adapter.sendRegisteredAttempt({ attemptId: "nonexistent" }, deliverySession);
    assert.ok(!result.ok); assert.equal(h.gmailRequests.length, 0); assert.equal(h.tokenCalls.length, 0);
  });
  it("拒絕裸草稿與前端 payload，沒有公開寄送入口", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    // @ts-expect-error 裸草稿不能傳給正式寄送接口。
    assert.ok(!(await h.adapter.sendRegisteredAttempt(h.mail.draft, deliverySession)).ok);
    assert.ok(!(await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id, payload: h.mail.draft } as { attemptId: string }, deliverySession)).ok);
    assert.equal(h.gmailRequests.length, 0);
  });
  it("兩個 Adapter 並發呼叫同一作業，Gmail 最多一次", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const second = createRegisteredGmailAdapter(h.deps);
    const results = await Promise.all([h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession),
      second.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession)]);
    assert.equal(results.filter(r => r.ok).length, 1); assert.equal(h.gmailRequests.length, 1);
    await second.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(h.gmailRequests.length, 1);
  });
  it("外社團 Session 不能領取或借用 OAuth", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    assert.ok(!(await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliveryForeignSession)).ok);
    assert.equal(h.tokenCalls.length, 0); assert.equal(h.gmailRequests.length, 0);
  });
  it("Sender DAL 回傳外社團身分時停止，不借用 OAuth", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const adapter = createRegisteredGmailAdapter({ ...h.deps, senderSource: {
      loadSender: async () => ({ clubId: "club-b", email: "other@example.invalid" }),
    } });
    const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.ok(result.ok); assert.equal(result.value.status, "unknown");
    assert.equal(h.tokenCalls.length, 0); assert.equal(h.gmailRequests.length, 0);
  });
  it("Gmail 成功才保存真實 Mock API ID，並建立獨立待回寫工作", async () => {
    const h = deliveryHarness(); const { attempt, result } = await h.send();
    assert.ok(result.ok); assert.equal(result.value.status, "sent");
    assert.equal(result.value.gmailMessageId, "fixture-api-message-id");
    assert.equal(h.jobs.get(attempt.id)!.outcome.status, "pending");
    assert.equal(h.sheets.appends, 0); assert.deepEqual(h.tokenCalls, ["club-a"]);
    const call = h.gmailRequests[0];
    assert.equal(call.url, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    assert.equal(call.init!.method, "POST"); assert.equal(call.init!.redirect, "error"); assert.equal(call.init!.cache, "no-store");
    assert.ok(call.init!.signal instanceof AbortSignal);
    assert.equal(new Headers(call.init!.headers).get("Authorization"), "Bearer fixture-token-club-a");
    assert.ok(!JSON.stringify(result).includes(h.mail.draft.body));
  });
  for (const cause of ["timeout", "network", "5xx"] as const) {
    it(`${cause} 只轉 unknown，不重試、不建立成功回寫工作`, async () => {
      const h = deliveryHarness();
      h.gmail.respond = async () => {
        if (cause === "5xx") return Response.json({}, { status: 503 });
        const error = new Error("fixture private HTTP detail"); error.name = cause === "timeout" ? "TimeoutError" : "Error"; throw error;
      };
      const { attempt, result } = await h.send();
      assert.ok(result.ok); assert.equal(result.value.status, "unknown");
      await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
      assert.equal(h.gmailRequests.length, 1); assert.equal(h.jobs.size, 0);
    });
  }
  for (const status of [400, 401, 403, 408, 429]) {
    it(`HTTP ${status} 沒有獨立可信拒絕證據，不能標 failed`, async () => {
      const h = deliveryHarness(); h.gmail.respond = async () => Response.json({ verified: true, private: "fixture" }, { status });
      const { result } = await h.send(); assert.ok(result.ok); assert.equal(result.value.status, "unknown");
      assert.equal(h.gmailRequests.length, 1); assert.equal(h.jobs.size, 0);
    });
  }
  for (const value of [{}, { id: "" }, { id: "bad\r\nid" }, { id: 123 }]) {
    it(`成功 HTTP 但 Message ID 無效也須 unknown：${JSON.stringify(value)}`, async () => {
      const h = deliveryHarness(); h.gmail.respond = async () => Response.json(value);
      const { result } = await h.send(); assert.ok(result.ok); assert.equal(result.value.status, "unknown");
      assert.equal(h.gmailRequests.length, 1);
    });
  }
  it("成功 HTTP 但無法解析回應時不重送", async () => {
    const h = deliveryHarness(); h.gmail.respond = async () => new Response("not-json");
    const { result } = await h.send(); assert.ok(result.ok); assert.equal(result.value.status, "unknown");
    assert.equal(h.gmailRequests.length, 1);
  });
  for (const committed of [false, true]) {
    it(`Gmail 已成功但 Neon 保存${committed ? "已完成後回應不明" : "失敗"}，不得再寄`, async () => {
      const h = deliveryHarness(); h.controls.failBeforeSent = !committed; h.controls.failAfterSent = committed;
      const { attempt, result } = await h.send(); assert.deepEqual(result, { ok: false, code: "unavailable" });
      await h.adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
      assert.equal(h.gmailRequests.length, 1);
      assert.equal(h.state.attempts.get(attempt.id)!.record.status, committed ? "sent" : "sending");
      assert.equal(h.jobs.size, committed ? 1 : 0);
    });
  }
  it("附件無法取得時不發送缺件郵件", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const adapter = createRegisteredGmailAdapter({ ...h.deps, attachments: {
      loadVersion: async () => { throw new Error("fixture private attachment detail"); },
    } });
    const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.ok(result.ok); assert.equal(result.value.status, "unknown"); assert.equal(h.gmailRequests.length, 0);
  });
  it("鎖定附件版本／社團／checksum 不符都停止", async () => {
    for (const field of ["clubId", "version", "draftRevision", "sha256"] as const) {
      const h = deliveryHarness(); const attempt = await h.reserve();
      const adapter = createRegisteredGmailAdapter({ ...h.deps, attachments: {
        async loadVersion(request) { return { ...await h.attachments.loadVersion(request), [field]: "mismatch" }; },
      } });
      await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
      assert.equal(h.gmailRequests.length, 0);
    }
  });
  it("Token Provider 失敗不外洩原始錯誤，也不呼叫 Gmail", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const adapter = createRegisteredGmailAdapter({ ...h.deps, tokenProvider: {
      getAccessToken: async () => { throw new Error(h.mail.draft.body); },
    } });
    const result = await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.ok(result.ok); assert.equal(result.value.status, "unknown"); assert.equal(h.gmailRequests.length, 0);
    assert.ok(!JSON.stringify(result).includes(h.mail.draft.body));
  });
  it("附件實際位元組被替換，不能只相信檔名或 manifest checksum", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const adapter = createRegisteredGmailAdapter({ ...h.deps, attachments: {
      async loadVersion(request) { return { ...await h.attachments.loadVersion(request), bytes: Buffer.from("wrong bytes") }; },
    } });
    await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(h.gmailRequests.length, 0);
  });
  it("準備附件期間 execution 已轉 unknown，不能開始遲到的 HTTP", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const adapter = createRegisteredGmailAdapter({ ...h.deps, attachments: {
      async loadVersion(request) {
        h.state.at = "2026-12-11T12:06:00+08:00";
        assert.ok((await h.store.recoverStaleSendingAttempt({ attemptId: attempt.id }, deliverySession)).ok);
        return h.attachments.loadVersion(request);
      },
    } });
    await adapter.sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(h.gmailRequests.length, 0); assert.equal(h.state.attempts.get(attempt.id)!.record.status, "unknown");
  });
  it("Dispatch 封包被替換，即使已領取也不能跳過 SHA-256 比對", async () => {
    const h = deliveryHarness(); const attempt = await h.reserve();
    const store = { ...h.store, async takeSendAttemptForDispatch(...args: Parameters<typeof h.store.takeSendAttemptForDispatch>) {
      const r = await h.store.takeSendAttemptForDispatch(...args);
      return r.ok ? { ok: true as const, value: { ...r.value, message: { ...r.value.message, body: "tampered" } } } : r;
    } };
    await createRegisteredGmailAdapter({ ...h.deps, store }).sendRegisteredAttempt({ attemptId: attempt.id }, deliverySession);
    assert.equal(h.gmailRequests.length, 0);
  });
});

describe("MIME UTF-8／CRLF／header injection／附件", () => {
  it("中文主旨、正文、附件位元組與已登記 Message-ID 完整保留", async () => {
    const h = deliveryHarness(); const { attempt } = await h.send();
    const mime = readMime(h);
    assert.equal(mime.replaceAll("\r\n", "").includes("\n"), false);
    const subject = mime.match(/^Subject: ([\s\S]*?)\r\n(?=Message-ID:)/m)![1];
    const decoded = [...subject.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map(m => Buffer.from(m[1], "base64").toString("utf8")).join("");
    assert.equal(decoded, h.mail.draft.subject);
    assert.ok(mime.includes(`Message-ID: ${attempt.messageIdHeader}`));
    const body = mime.match(/Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/)![1];
    assert.equal(Buffer.from(body.replaceAll("\r\n", ""), "base64").toString("utf8"), h.mail.draft.body.replace(/\r?\n/g, "\r\n"));
    const attachment = mime.match(/Content-Disposition: attachment;[\s\S]+?\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/)![1];
    assert.deepEqual(Buffer.from(attachment.replaceAll("\r\n", ""), "base64"), fixtureBytes);
    assert.ok(mime.includes("filename*0*=utf-8''"));
    const encodedName = [...mime.matchAll(/filename\*\d+\*=([^;\r\n]+)/g)].map(m => m[1]).join("").replace(/^utf-8''/, "");
    assert.equal(decodeURIComponent(encodedName), "虛構企劃書.pdf");
    assert.match(JSON.parse(String(h.gmailRequests[0].init!.body)).raw, /^[A-Za-z0-9_-]+$/);
  });
  it("To／Cc／Bcc 不改寫地址，正文僅 canonical CRLF；無附件也合法", async () => {
    const h = deliveryHarness(); const draft = { ...h.mail.draft, cc: ["copy@example.invalid"], bcc: ["blind@example.invalid"], attachments: [] };
    const mime = Buffer.from(await buildMailMime({ ...mimeInput(h), draft }), "base64url").toString("utf8");
    assert.ok(mime.includes(`To: ${draft.to[0]}\r\nCc: copy@example.invalid\r\nBcc: blind@example.invalid`));
    assert.ok(!mime.includes("multipart/mixed"));
  });
  it("長中文主旨按完整 UTF-8 字元折行，encoded word 不超過 75 字", async () => {
    const h = deliveryHarness(); const subject = "中文主旨😀".repeat(70);
    const mime = Buffer.from(await buildMailMime({ ...mimeInput(h), draft: { ...h.mail.draft, subject } }), "base64url").toString("utf8");
    const words = [...mime.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
    assert.equal(words.map(m => Buffer.from(m[1], "base64").toString("utf8")).join(""), subject);
    assert.ok(words.every(m => m[0].length <= 75));
  });
  it("不以 UTF-8 replacement character 靜默改寫無效 Unicode 核准內容", async () => {
    const h = deliveryHarness();
    await assert.rejects(buildMailMime({ ...mimeInput(h), draft: { ...h.mail.draft, subject: "bad\uD800" } }), MailMimeError);
    await assert.rejects(buildMailMime({ ...mimeInput(h), draft: { ...h.mail.draft, body: "bad\uD800" } }), MailMimeError);
  });
  for (const field of ["subject", "to", "cc", "bcc", "from", "messageIdHeader", "fileName"] as const) {
    it(`拒絕 ${field} 的 header injection`, async () => {
      const h = deliveryHarness(); const input = mimeInput(h); const injected = "victim@example.invalid\r\nBcc: attacker@example.invalid";
      if (field === "from" || field === "messageIdHeader") input[field] = injected;
      else if (field === "fileName") input.attachments = { async loadVersion(request) { return { ...await h.attachments.loadVersion(request), fileName: injected }; } };
      else input.draft = { ...input.draft, [field]: field === "subject" ? injected : [injected] };
      await assert.rejects(buildMailMime(input), MailMimeError);
    });
  }
});
