// 社團自帶金鑰（BYOK）支援的三家 AI 廠商（D-003、D-035）。只能在伺服器端 import。
//
// 這裡只放「不碰資料庫」的部分：廠商清單、預設模型、key 格式檢查、用 key 建立模型。
// key 的加密在 club-key.ts，確認 key 有效在 verify-key.ts。

import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export const AI_PROVIDERS = ["openai", "anthropic", "google"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const PROVIDER_LABEL: Record<AiProvider, string> = {
  openai: "OpenAI（GPT）",
  anthropic: "Anthropic（Claude）",
  google: "Google（Gemini）",
};

/**
 * 各家預設模型：CP 值最高、又能可靠做工具呼叫的等級（D-035，12/4 依第三方價格整理）。
 * 可用環境變數 AI_MODEL_OPENAI／AI_MODEL_ANTHROPIC／AI_MODEL_GOOGLE 換掉。
 */
export const DEFAULT_MODELS: Record<AiProvider, string> = {
  openai: "gpt-5.4-mini",
  anthropic: "claude-haiku-5-5",
  google: "gemini-3.8-flash",
};

export type AiKeyErrorCode = "invalid_provider" | "invalid_key" | "invalid_model";

const MESSAGES: Record<AiKeyErrorCode, string> = {
  invalid_provider: "不支援這家 AI 廠商",
  invalid_key: "API key 格式不正確",
  invalid_model: "模型名稱格式不正確",
};

/** 錯誤訊息是固定文字，不包含使用者輸入的 key */
export class AiKeyError extends Error {
  readonly code: AiKeyErrorCode;
  constructor(code: AiKeyErrorCode) {
    super(MESSAGES[code]);
    this.name = "AiKeyError";
    this.code = code;
  }
}

export function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === "string" && (AI_PROVIDERS as readonly string[]).includes(value);
}

export function parseProvider(value: unknown): AiProvider {
  if (!isAiProvider(value)) throw new AiKeyError("invalid_provider");
  return value;
}

const MODEL_ID = /^[A-Za-z0-9._:-]{1,100}$/;

export function parseModelId(value: unknown): string {
  if (typeof value !== "string" || !MODEL_ID.test(value)) throw new AiKeyError("invalid_model");
  return value;
}

/** 社團沒指定模型時用的模型；環境變數格式不對就忽略，回到預設 */
export function defaultModelFor(provider: AiProvider, env: Record<string, string | undefined> = process.env): string {
  const fromEnv = env[`AI_MODEL_${provider.toUpperCase()}`]?.trim();
  return fromEnv && MODEL_ID.test(fromEnv) ? fromEnv : DEFAULT_MODELS[provider];
}

/**
 * 整理使用者貼上的 key：去掉前後空白；只能是可見的 ASCII 字元、長度 20～300。
 * 三家的 key 前綴會變，所以不檢查前綴，有沒有效交給 verify-key.ts 實際打一次。
 */
export function normalizeApiKey(value: unknown): string {
  if (typeof value !== "string") throw new AiKeyError("invalid_key");
  const key = value.trim();
  if (key.length < 20 || key.length > 300 || !/^[\x21-\x7e]+$/.test(key)) throw new AiKeyError("invalid_key");
  return key;
}

/** 網頁上只顯示最後 4 碼 */
export function keyLast4(apiKey: string): string {
  return apiKey.slice(-4);
}

/** 用指定的 key 建立模型。fetcher 只給測試換成假的 */
export function createLanguageModel(
  provider: AiProvider,
  apiKey: string,
  modelId: string,
  fetcher?: typeof fetch,
): LanguageModel {
  const model = parseModelId(modelId);
  const options = { apiKey, ...(fetcher ? { fetch: fetcher } : {}) };
  switch (provider) {
    case "openai":
      return createOpenAI(options)(model);
    case "anthropic":
      return createAnthropic(options)(model);
    case "google":
      return createGoogle(options)(model);
    default:
      throw new AiKeyError("invalid_provider");
  }
}
