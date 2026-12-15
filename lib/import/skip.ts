// 「沒有舊資料，略過」（M5）：記下這個社團已略過匯入（club.import_skipped_at）。只能在伺服器端 import。
// 首頁（B 線 M6）用 readImportSkipped 決定匯入引導卡怎麼顯示。
//
// clubId 一律由伺服器從已驗證的 session 取得，不採用前端資料；只有公關長可以略過（handleImportSkip 檢查）。

import type { Kysely } from "kysely";

import type { CurrentUser } from "../current-member.ts";
import type { Database } from "../db/index.ts";

/** 這個社團選過「略過匯入」嗎 */
export async function readImportSkipped(db: Kysely<Database>, clubId: string): Promise<boolean> {
  const row = await db.selectFrom("club").select("import_skipped_at").where("id", "=", clubId).executeTakeFirst();
  return Boolean(row?.import_skipped_at);
}

/** 記下略過的時間；已經略過過就保留第一次的時間 */
export async function markImportSkipped(db: Kysely<Database>, clubId: string): Promise<void> {
  await db
    .updateTable("club")
    .set({ import_skipped_at: new Date() })
    .where("id", "=", clubId)
    .where("import_skipped_at", "is", null)
    .execute();
}

export interface SkipDeps {
  baseUrl: string;
  getUser(headers: Headers): Promise<CurrentUser | null>;
  mark(clubId: string): Promise<void>;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function isSameOrigin(request: Request, baseUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(baseUrl).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/** POST /api/import/skip：只有公關長可以；成功後由畫面導回首頁 */
export async function handleImportSkip(request: Request, deps: SkipDeps): Promise<Response> {
  if (!isSameOrigin(request, deps.baseUrl)) return json({ ok: false, message: "這次的請求無效，請重新整理頁面再試。" }, 403);
  const user = await deps.getUser(request.headers);
  if (!user) return json({ ok: false, message: "請先登入。" }, 401);
  if (user.role !== "pr_lead" || !user.clubId) return json({ ok: false, message: "只有公關長可以設定匯入舊資料。" }, 403);
  try {
    await deps.mark(user.clubId);
  } catch {
    console.error("import skip: 記錄失敗");
    return json({ ok: false, message: "暫時記不下來，請稍後再試一次。" }, 500);
  }
  return json({ ok: true });
}
