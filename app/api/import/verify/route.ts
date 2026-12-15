// 匯入舊資料（/import）：「核對這一批」。重新讀社團試算表，看中斷的那批實際寫進去多少。流程寫在 lib/import/verify.ts。

import { createCommitDeps } from "@/lib/import/commit-deps";
import { handleImportVerify } from "@/lib/import/verify";

const error = (status: number, code: string, message: string) =>
  Response.json({ ok: false, code, message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const deps = createCommitDeps();
  if (!deps) return error(503, "not_configured", "匯入功能還沒設定好，請聯絡專案開發者。");
  try {
    return await handleImportVerify(request, deps);
  } catch {
    console.error("import verify: 意外錯誤");
    return error(500, "unexpected", "核對時發生錯誤，這批的狀態沒有改變，請稍後再試。");
  }
}
