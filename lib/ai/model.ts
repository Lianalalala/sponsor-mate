// 模型設定集中在這裡（D-003 模型抽象層、D-035 社團自帶金鑰）。只能在伺服器端 import。
// 我們自己的 key 放在 .env.local 的 ANTHROPIC_API_KEY，由 @ai-sdk/anthropic 自動讀取。

import { anthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";

import { decryptClubAiKey } from "./club-key.ts";
import { createLanguageModel, defaultModelFor, type AiProvider } from "./providers.ts";

const DEFAULT_MODEL = "claude-haiku-5-5";

export function getWashingModel(): LanguageModel {
  return anthropic(process.env.WASHING_MODEL ?? DEFAULT_MODEL);
}

/** 資料庫裡一個社團的 AI 設定（club_ai_key 的一列）；資料庫部分之後再接 */
export interface StoredClubAiKey {
  provider: AiProvider;
  /** 空的代表用該家預設模型 */
  model: string | null;
  encryptedKey: string;
}

export interface ClubModelDeps {
  loadClubKey(clubId: string): Promise<StoredClubAiKey | null>;
  /** TOKEN_ENCRYPTION_KEY；用到時才讀，社團沒填 key 就不需要 */
  getEncryptionKey(): Buffer;
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
}

export interface ClubModel {
  model: LanguageModel;
  provider: AiProvider;
  modelId: string;
  /** club：用社團自己的 key；ours：社團還沒填，暫用我們的 key（D-035） */
  source: "club" | "ours";
}

/**
 * 依社團設定建立模型。呼叫端要先確認操作的人屬於這個社團。
 * 解密出來的 key 只放進這次建立的模型裡，不暫存、不記錄。
 * 社團的 key 解不開時直接丟錯（不偷偷改用我們的 key），讓公關長知道要重新設定。
 */
export async function getClubModel(clubId: string, deps: ClubModelDeps): Promise<ClubModel> {
  const env = deps.env ?? process.env;
  const stored = await deps.loadClubKey(clubId);
  if (!stored) {
    const modelId = defaultModelFor("anthropic", env);
    return { model: anthropic(modelId), provider: "anthropic", modelId, source: "ours" };
  }
  const apiKey = decryptClubAiKey(stored.encryptedKey, clubId, deps.getEncryptionKey());
  const modelId = stored.model ?? defaultModelFor(stored.provider, env);
  return {
    model: createLanguageModel(stored.provider, apiKey, modelId, deps.fetcher),
    provider: stored.provider,
    modelId,
    source: "club",
  };
}
