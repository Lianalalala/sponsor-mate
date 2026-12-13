// 匯入舊資料（/import）第三步：照計畫寫進社團試算表。流程寫在 lib/import/commit.ts。

import { handleImportCommit } from "@/lib/import/commit";
import { createCommitDeps } from "@/lib/import/commit-deps";

const error = (status: number, code: string, message: string) =>
  Response.json({ ok: false, code, message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const deps = createCommitDeps();
  if (!deps) return error(503, "not_configured", "匯入功能還沒設定好，請聯絡專案開發者。");
  try {
    return await handleImportCommit(request, deps);
  } catch {
    // 例如資料庫連不上；只記類型，不記內容
    console.error("import commit: 意外錯誤");
    return error(500, "unexpected",
      "寫入前發生錯誤。請先不要重按，重新整理頁面確認社團資料庫的狀態；如果一直出現，請聯絡專案開發者。");
  }
}
