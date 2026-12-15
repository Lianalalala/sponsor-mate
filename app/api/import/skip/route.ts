// 匯入舊資料第一步「沒有舊資料，略過」：記下這個社團已略過匯入。流程寫在 lib/import/skip.ts。

import { readClubConnectConfig } from "@/lib/club-connect/deps";
import { getCurrentUser } from "@/lib/current-member";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import { handleImportSkip, markImportSkipped } from "@/lib/import/skip";

export async function POST(request: Request) {
  const config = readClubConnectConfig();
  if (!config || !isDatabaseConfigured()) {
    return Response.json({ ok: false, message: "這個功能還沒設定好，請聯絡專案開發者。" }, { status: 503 });
  }
  return handleImportSkip(request, {
    baseUrl: config.baseUrl,
    getUser: (headers) => getCurrentUser(headers),
    mark: (clubId) => markImportSkipped(getDb(), clubId),
  });
}
