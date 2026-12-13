// 社團 AI key 的加解密（D-027、D-035）。只能在伺服器端 import。
//
// 用 lib/crypto/secret-box.ts，用途固定是 club_api_key、綁定社團 ID：
// 密文搬到別的社團、或拿去當 refresh token，都解不開。

import { bindingFor, decryptSecret, encryptSecret } from "../crypto/secret-box.ts";
import { normalizeApiKey } from "./providers.ts";

export function encryptClubAiKey(apiKey: string, clubId: string, key: Buffer): string {
  return encryptSecret(normalizeApiKey(apiKey), key, bindingFor("club_api_key", clubId));
}

export function decryptClubAiKey(encryptedKey: string, clubId: string, key: Buffer): string {
  return decryptSecret(encryptedKey, key, bindingFor("club_api_key", clubId));
}
