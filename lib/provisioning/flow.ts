// 「建立資料庫」按鈕送到 POST /api/club/spreadsheet 後要做的事。只能在伺服器端 import。
//
//   檢查表單來自自己的網站 → 交給蘇的 provisionClubSpreadsheet（權限、登記、建表、綁定）
//   → 依結果導回 onboarding 的「建立資料庫」步驟
//
// 用到的外部東西（登入資訊、資料庫、社團 token、Google）都由 ProvisionHttpDeps 傳進來，
// 正式環境在 lib/provisioning/deps.ts 組好；測試時換成假的。
//
// 結果直接導回 /onboarding/database（F3：不經過「/」，避免閃一下 Landing 頁），
// 用 ?sheet=<狀態> 或 ?sheet_error=<代碼> 告訴那一頁要顯示哪段固定訊息；
// 網址和紀錄（console）都不會出現 token、試算表 ID、社團名稱或錯誤原文。

import type { MemberRole } from "../members.ts";
import {
  provisionClubSpreadsheet,
  type ProvisioningBlockCode,
  type ProvisioningResult,
  type ProvisioningStore,
} from "../sheets/provisioning.ts";
import { provisionResultPath } from "../onboarding/result-redirect.ts";

/** 由已驗證的 Session 和資料庫名單得出，不採用前端送來的任何資料 */
export interface ProvisionUser {
  id: string;
  clubId: string | null;
  role: MemberRole | null;
}

export interface ProvisionHttpDeps {
  /** 網站的正式網址（BETTER_AUTH_URL），用來檢查來源和組導回網址 */
  baseUrl: string;
  getCurrentUser(headers: Headers): Promise<ProvisionUser | null>;
  /** 用登入者的 user id 建立資料庫存取；每個方法都會再確認他是這個社團的公關長 */
  createStore(userId: string): ProvisioningStore;
  getAccessToken(clubId: string): Promise<string>;
  createClubSpreadsheet(accessToken: string, clubName: string): Promise<string>;
}

/** 首頁顯示訊息用的狀態與代碼 */
export type ProvisionNoticeStatus = "ready" | "in_progress" | "needs_review";
export type ProvisionErrorCode = ProvisioningBlockCode | "not_configured" | "bad_request" | "unexpected";
type Outcome = { status: ProvisionNoticeStatus } | { error: ProvisionErrorCode };

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

export function provisionRedirectUrl(baseUrl: string, outcome: Outcome): string {
  return new URL(provisionResultPath(outcome), baseUrl).toString();
}

/** 表單一定要從我們自己的網站送出（擋下別的網站偷偷替公關長按建立） */
function isSameOrigin(request: Request, baseUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(baseUrl).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/**
 * 蘇的核心先呼叫 getActor 才會碰資料庫，所以資料庫存取等知道 user id 後才建立。
 * 還沒確認身分就被呼叫時直接丟錯（核心會當成讀取失敗，不會建表）。
 */
function storeAfterActor(deps: ProvisionHttpDeps, userId: () => string | null): ProvisioningStore {
  let store: ProvisioningStore | undefined;
  const get = () => {
    const id = userId();
    if (id === null) throw new Error("尚未確認操作者");
    store ??= deps.createStore(id);
    return store;
  };
  return {
    readState: (clubId) => get().readState(clubId),
    reserve: (clubId) => get().reserve(clubId),
    recordKnownId: (clubId, operationId, spreadsheetId, stage) =>
      get().recordKnownId(clubId, operationId, spreadsheetId, stage),
    complete: (clubId, operationId, spreadsheetId) => get().complete(clubId, operationId, spreadsheetId),
    markNeedsReview: (clubId, operationId, reason) => get().markNeedsReview(clubId, operationId, reason),
  };
}

/** 只記固定代碼，開發者看 Vercel 紀錄時知道發生什麼事 */
function logResult(result: ProvisioningResult): void {
  if (result.status === "needs_review") {
    console.error("provisioning: 需要人工核對", result.reason, result.reviewRecorded ? "已記錄" : "未記錄");
  } else if (result.status === "blocked" && result.code !== "not_signed_in" && result.code !== "forbidden") {
    console.error("provisioning: 無法建立", result.code);
  }
}

export async function handleProvision(request: Request, deps: ProvisionHttpDeps): Promise<Response> {
  const back = (outcome: Outcome) => redirect(provisionRedirectUrl(deps.baseUrl, outcome));

  if (!isSameOrigin(request, deps.baseUrl)) return back({ error: "bad_request" });

  let userId: string | null = null;
  let result: ProvisioningResult;
  try {
    result = await provisionClubSpreadsheet({
      async getActor() {
        const user = await deps.getCurrentUser(request.headers);
        if (!user) return null;
        userId = user.id;
        return { clubId: user.clubId, role: user.role };
      },
      store: storeAfterActor(deps, () => userId),
      getAccessToken: (clubId) => deps.getAccessToken(clubId),
      createClubSpreadsheet: (accessToken, clubName) => deps.createClubSpreadsheet(accessToken, clubName),
    });
  } catch {
    // 核心本身不該丟錯；萬一丟了，不知道建到哪裡，交給開發者核對
    console.error("provisioning: 流程意外中斷");
    return back({ error: "unexpected" });
  }

  logResult(result);
  if (result.status === "blocked") return back({ error: result.code });
  return back({ status: result.status });
}
