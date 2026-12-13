// 社團自帶 AI key（D-035）：key 格式、加解密、確認 key 有效、依社團建立模型。
// 全部用假的 fetch，不會真的呼叫 AI，也不花錢。key 都是測試假值。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { generateText } from "ai";

import { decryptClubAiKey, encryptClubAiKey } from "../ai/club-key.ts";
import { getClubModel } from "../ai/model.ts";
import {
  AiKeyError,
  DEFAULT_MODELS,
  defaultModelFor,
  keyLast4,
  normalizeApiKey,
  parseModelId,
  parseProvider,
  type AiProvider,
} from "../ai/providers.ts";
import { verifyApiKey } from "../ai/verify-key.ts";
import { parseKey } from "../crypto/secret-box.ts";

const ENC = parseKey(Buffer.alloc(32, 7).toString("base64"));
const CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER_CLUB = "22222222-2222-4222-8222-222222222222";
const FAKE_KEY = "sk-fake-club-key-DO-NOT-LEAK-1234";

// 三家成功時的最小回應（只放 AI SDK 解析需要的欄位）
const OK_BODY: Record<AiProvider, unknown> = {
  anthropic: {
    id: "msg_1", type: "message", role: "assistant", model: "m",
    content: [{ type: "text", text: "OK" }], stop_reason: "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
  },
  google: {
    candidates: [{ content: { role: "model", parts: [{ text: "OK" }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
  },
  openai: {
    id: "resp_1", object: "response", created_at: 1, status: "completed", model: "m",
    output: [{ type: "message", id: "msg_1", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: "OK", annotations: [] }] }],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2,
      input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    incomplete_details: null,
  },
};

interface Seen { url: string; headers: Headers }

function fakeFetch(status: number, body: unknown, seen: Seen[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input instanceof Request ? input.url : input), headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

/** key 有沒有出現在請求裡（三家放的位置不同） */
function keySent(seen: Seen[]): boolean {
  return seen.some(({ url, headers }) =>
    url.includes(FAKE_KEY) || [...headers.values()].some((value) => value.includes(FAKE_KEY)));
}

describe("AI key 格式", () => {
  it("去掉前後空白；太短、太長、有空白或中文都拒絕，錯誤訊息不含 key", () => {
    assert.equal(normalizeApiKey(`  ${FAKE_KEY}\n`), FAKE_KEY);
    for (const bad of ["short", "x".repeat(301), "sk-has space-1234567890", "sk-中文-1234567890abcd", 123, null]) {
      assert.throws(() => normalizeApiKey(bad), (error: unknown) =>
        error instanceof AiKeyError && error.code === "invalid_key" && !error.message.includes("sk-"));
    }
  });

  it("只顯示最後 4 碼", () => {
    assert.equal(keyLast4(FAKE_KEY), "1234");
  });

  it("廠商只能是三家之一；模型名稱有格式限制", () => {
    assert.equal(parseProvider("google"), "google");
    assert.throws(() => parseProvider("mistral"), AiKeyError);
    assert.equal(parseModelId("gpt-5.4-mini"), "gpt-5.4-mini");
    assert.throws(() => parseModelId("model; drop"), AiKeyError);
  });

  it("預設模型可用環境變數換；格式不對就回到預設", () => {
    assert.equal(defaultModelFor("openai", {}), DEFAULT_MODELS.openai);
    assert.equal(defaultModelFor("openai", { AI_MODEL_OPENAI: "gpt-5.4-nano" }), "gpt-5.4-nano");
    assert.equal(defaultModelFor("google", { AI_MODEL_GOOGLE: "bad model" }), DEFAULT_MODELS.google);
  });
});

describe("AI key 加解密", () => {
  it("加密後看不到原文；同一社團解得開，別的社團解不開", () => {
    const encrypted = encryptClubAiKey(FAKE_KEY, CLUB, ENC);
    assert.ok(encrypted.startsWith("v1:"));
    assert.ok(!encrypted.includes(FAKE_KEY));
    assert.equal(decryptClubAiKey(encrypted, CLUB, ENC), FAKE_KEY);
    assert.throws(() => decryptClubAiKey(encrypted, OTHER_CLUB, ENC));
  });

  it("格式不對的 key 不會被加密存起來", () => {
    assert.throws(() => encryptClubAiKey("short", CLUB, ENC), AiKeyError);
  });
});

describe("確認 key 有效", () => {
  for (const provider of ["openai", "anthropic", "google"] as const) {
    it(`${provider}：成功回應 → ok，而且真的用了社團的 key`, async () => {
      const seen: Seen[] = [];
      const result = await verifyApiKey({
        provider, apiKey: FAKE_KEY, model: DEFAULT_MODELS[provider], fetcher: fakeFetch(200, OK_BODY[provider], seen),
      });
      assert.deepEqual(result, { ok: true });
      assert.equal(seen.length, 1);
      assert.ok(keySent(seen));
    });
  }

  const cases: [string, AiProvider, number, unknown, string][] = [
    ["401 → key 無效", "openai", 401, { error: { message: `Incorrect API key ${FAKE_KEY}` } }, "invalid_key"],
    ["403 → key 無效", "anthropic", 403, { error: { type: "permission_error", message: "no" } }, "invalid_key"],
    ["Gemini 400 API_KEY_INVALID → key 無效", "google", 400,
      { error: { code: 400, message: "API key not valid", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } },
      "invalid_key"],
    ["429 → 沒有額度", "openai", 429, { error: { message: "quota" } }, "no_quota"],
    ["404 → 模型不能用", "google", 404, { error: { code: 404, message: "not found", status: "NOT_FOUND" } }, "model_unavailable"],
    ["500 → 暫時無法確認", "anthropic", 500, { error: { type: "api_error", message: "x" } }, "unavailable"],
  ];
  for (const [name, provider, status, body, code] of cases) {
    it(`${name}，只呼叫一次、不重試，結果不含原文`, async () => {
      const seen: Seen[] = [];
      const result = await verifyApiKey({
        provider, apiKey: FAKE_KEY, model: DEFAULT_MODELS[provider], fetcher: fakeFetch(status, body, seen),
      });
      assert.deepEqual(result, { ok: false, code });
      assert.equal(seen.length, 1);
      assert.ok(!JSON.stringify(result).includes(FAKE_KEY));
    });
  }

  it("網路斷線 → 暫時無法確認", async () => {
    const result = await verifyApiKey({
      provider: "openai", apiKey: FAKE_KEY, model: "gpt-5.4-mini",
      fetcher: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch,
    });
    assert.deepEqual(result, { ok: false, code: "unavailable" });
  });
});

describe("依社團建立模型", () => {
  const deps = (stored: Parameters<typeof getClubModel>[1]["loadClubKey"], fetcher?: typeof fetch) => ({
    loadClubKey: stored,
    getEncryptionKey: () => ENC,
    env: {},
    fetcher,
  });

  it("社團還沒填 key：暫用我們的 Claude，不讀加密鑰匙", async () => {
    const result = await getClubModel(CLUB, {
      loadClubKey: async () => null,
      getEncryptionKey: () => { throw new Error("不該用到"); },
      env: {},
    });
    assert.equal(result.source, "ours");
    assert.equal(result.provider, "anthropic");
    assert.equal(result.modelId, DEFAULT_MODELS.anthropic);
  });

  it("社團填了 Gemini key、沒指定模型：用社團的 key 和 Gemini 預設模型", async () => {
    const seen: Seen[] = [];
    const encryptedKey = encryptClubAiKey(FAKE_KEY, CLUB, ENC);
    const result = await getClubModel(CLUB, deps(async () => ({ provider: "google", model: null, encryptedKey }),
      fakeFetch(200, OK_BODY.google, seen)));
    assert.equal(result.source, "club");
    assert.equal(result.modelId, DEFAULT_MODELS.google);
    const { text } = await generateText({ model: result.model, prompt: "hi", maxRetries: 0 });
    assert.equal(text, "OK");
    assert.ok(keySent(seen));
  });

  it("社團指定模型時用社團指定的", async () => {
    const encryptedKey = encryptClubAiKey(FAKE_KEY, CLUB, ENC);
    const result = await getClubModel(CLUB, deps(async () => ({ provider: "openai", model: "gpt-5.4", encryptedKey })));
    assert.equal(result.modelId, "gpt-5.4");
  });

  it("別的社團的密文：解不開就丟錯，不會偷偷改用我們的 key", async () => {
    const encryptedKey = encryptClubAiKey(FAKE_KEY, OTHER_CLUB, ENC);
    await assert.rejects(getClubModel(CLUB, deps(async () => ({ provider: "anthropic", model: null, encryptedKey }))));
  });
});
