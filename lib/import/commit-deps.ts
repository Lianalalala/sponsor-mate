// 「照計畫寫入」與「核對這一批」的正式接線：真的登入資訊、真的資料庫、真的社團試算表。只能在伺服器端 import。

import { readClubConnectConfig } from "../club-connect/deps.ts";
import { getCurrentUser } from "../current-member.ts";
import { getDb, isDatabaseConfigured } from "../db/index.ts";
import { dbBatchStore } from "./batch-store.ts";
import { openClubSheet } from "./club-sheet.ts";
import type { CommitDeps } from "./commit.ts";
import { checkImportSchema } from "./schema-check.ts";
import type { VerifyDeps } from "./verify.ts";

/** 設定不齊時回傳 null；CommitDeps 也滿足 VerifyDeps（核對只讀表、解除批次） */
export function createCommitDeps(): (CommitDeps & VerifyDeps) | null {
  const config = readClubConnectConfig();
  if (!config || !isDatabaseConfigured()) return null;
  return {
    baseUrl: config.baseUrl,
    getUser: (headers) => getCurrentUser(headers),
    openSheet: (user) => openClubSheet(user),
    createStore: (userId, clubId) => dbBatchStore(getDb(), userId, clubId),
    checkSchema: () => checkImportSchema(getDb()),
    now: () => new Date(),
  };
}
