// 存 key 之前先打一次最小的請求，確認 key 有效、有額度（D-035）。只能在伺服器端 import。
//
// 結果只有固定代碼。廠商的錯誤回應可能夾帶 key 的片段，所以不回傳、也不記錄任何原文。

import { APICallError, generateText } from "ai";

import { createLanguageModel, type AiProvider } from "./providers.ts";

export type VerifyKeyResult =
  | { ok: true }
  | { ok: false; code: "invalid_key" | "no_quota" | "model_unavailable" | "unavailable" };

const TIMEOUT_MS = 15_000;

function classify(error: unknown): VerifyKeyResult {
  if (!APICallError.isInstance(error)) return { ok: false, code: "unavailable" };
  const status = error.statusCode;
  if (status === 401 || status === 403) return { ok: false, code: "invalid_key" };
  // Gemini 的 key 錯誤回 400，內容帶 API_KEY_INVALID；只用來分類，不保留
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(error.responseBody ?? "")) {
    return { ok: false, code: "invalid_key" };
  }
  if (status === 402 || status === 429) return { ok: false, code: "no_quota" };
  if (status === 404) return { ok: false, code: "model_unavailable" };
  return { ok: false, code: "unavailable" };
}

export async function verifyApiKey(input: {
  provider: AiProvider;
  apiKey: string;
  model: string;
  fetcher?: typeof fetch;
}): Promise<VerifyKeyResult> {
  try {
    await generateText({
      model: createLanguageModel(input.provider, input.apiKey, input.model, input.fetcher),
      prompt: "Reply with OK.",
      maxOutputTokens: 16,
      // 失敗不重試：重試會多花社團的錢，也拖慢設定頁
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { ok: true };
  } catch (error) {
    return classify(error);
  }
}
