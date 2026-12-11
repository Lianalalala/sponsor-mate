// 內部流程與離線測試入口；產品只能從 connection.ts 的 server-only 邊界使用。
import { ClubTokenError, type ClubTokenProvider } from "../club-connect/access-token.ts";
import type { CurrentUser } from "../current-member.ts";
import { SHEET_DEFINITIONS } from "./schema.ts";
import { SheetsError, type SheetCell, type SheetsConnection } from "./transport.ts";

export interface SheetsReader {
  readValues(range: string): Promise<SheetCell[][]>;
}

export interface ClubSheetBinding {
  clubId: string;
  spreadsheetId: string | null;
}

/** 全部由可信伺服器注入；不是可以由 HTTP 傳入的資料。 */
export interface SheetsConnectionDeps {
  getCurrentUser(headers: Headers): Promise<Pick<CurrentUser, "clubId" | "role"> | null>;
  readBinding(clubId: string): Promise<ClubSheetBinding | null>;
  getTokenProvider(): Pick<ClubTokenProvider, "getAccessToken" | "forget"> | null;
  createClient(connection: SheetsConnection): SheetsReader;
}

export type SheetsConnectionStatus =
  | "ready"
  | "not_signed_in"
  | "no_club"
  | "forbidden"
  | "needs_setup"
  | "not_configured"
  | "database_error"
  | "authorization_required"
  | "read_failed"
  | "schema_mismatch"
  | "unavailable";

type FailureStatus = Exclude<SheetsConnectionStatus, "ready">;
type Failure = { status: FailureStatus };
export type SheetsConnectionResult = { status: "ready"; clubId: string; client: SheetsReader } | Failure;

/** 僅保留固定狀態，不保留原始例外、SQL、Google 內文、憑證或儲存格。 */
export class SheetsConnectionError extends Error {
  readonly status: FailureStatus;

  constructor(status: FailureStatus) {
    super(`Sheets 連線無法使用（${status}）`);
    this.name = "SheetsConnectionError";
    this.status = status;
  }
}

type Bound = { status: "bound"; clubId: string; spreadsheetId: string };

async function readAuthorizedBinding(headers: Headers, deps: SheetsConnectionDeps): Promise<Bound | Failure> {
  let user;
  try {
    user = await deps.getCurrentUser(headers);
  } catch {
    // Session 與成員查詢共用既有入口，不能臆測是哪一層失敗。
    return { status: "unavailable" };
  }
  if (!user) return { status: "not_signed_in" };
  if (typeof user.clubId !== "string" || user.clubId.trim() === "") return { status: "no_club" };
  if (user.role !== "member" && user.role !== "pr_lead") return { status: "forbidden" };

  let binding;
  try {
    binding = await deps.readBinding(user.clubId);
  } catch {
    return { status: "database_error" };
  }
  if (!binding || binding.clubId !== user.clubId) return { status: "forbidden" };
  if (binding.spreadsheetId === null) return { status: "needs_setup" };
  if (typeof binding.spreadsheetId !== "string" || !/^[A-Za-z0-9_-]+$/.test(binding.spreadsheetId)) {
    return { status: "unavailable" };
  }
  return { status: "bound", clubId: binding.clubId, spreadsheetId: binding.spreadsheetId };
}

/** 只依 Session／Neon 解析社團；不接收 clubId、spreadsheetId 或 token 參數。 */
export async function resolveSheetsConnection(
  requestHeaders: Headers,
  deps: SheetsConnectionDeps,
): Promise<SheetsConnectionResult> {
  const headers = new Headers(requestHeaders);
  const binding = await readAuthorizedBinding(headers, deps);
  if (binding.status !== "bound") return binding;

  let provider;
  try {
    provider = deps.getTokenProvider();
  } catch {
    return { status: "unavailable" };
  }
  if (!provider) return { status: "not_configured" };
  const tokens = provider;

  return {
    status: "ready",
    // 只供可信伺服器呼叫端核對快照社團，不回傳到 HTTP。
    clubId: binding.clubId,
    // 只提供讀取能力；不把底層 appendRows、綁定 ID 或 token 回傳給呼叫端。
    client: {
      async readValues(range) {
        const current = await readAuthorizedBinding(headers, deps);
        if (current.status !== "bound") throw new SheetsConnectionError(current.status);
        if (current.clubId !== binding.clubId || current.spreadsheetId !== binding.spreadsheetId) {
          throw new SheetsConnectionError("forbidden");
        }

        let accessToken: string;
        try {
          accessToken = await tokens.getAccessToken(binding.clubId);
        } catch (error) {
          const requiresAuthorization = error instanceof ClubTokenError &&
            ["not_connected", "revoked", "missing_scopes"].includes(error.code);
          throw new SheetsConnectionError(requiresAuthorization ? "authorization_required" : "unavailable");
        }

        try {
          // 每次讀取先向既有 provider 取憑證；token 只留在這次 HTTP 操作的 closure。
          return await deps.createClient({
            spreadsheetId: binding.spreadsheetId,
            getAccessToken: async () => accessToken,
          }).readValues(range);
        } catch (error) {
          if (error instanceof SheetsError && error.code === "authorization") {
            try { tokens.forget(binding.clubId); } catch { /* 清快取失敗也不能洩漏例外或重試。 */ }
            throw new SheetsConnectionError("authorization_required");
          }
          throw new SheetsConnectionError("read_failed");
        }
      },
    },
  };
}

/** 真正讀取五個分頁的第 1 列；不讀說明列、歷史資料，也不建立／修復試算表。 */
export async function checkSheetsConnection(
  headers: Headers,
  deps: SheetsConnectionDeps,
): Promise<{ status: SheetsConnectionStatus }> {
  const connection = await resolveSheetsConnection(headers, deps);
  if (connection.status !== "ready") return connection;
  try {
    for (const sheet of SHEET_DEFINITIONS) {
      const rows = await connection.client.readValues(`'${sheet.title}'!1:1`);
      if (rows.length !== 1 || rows[0].length !== sheet.columns.length ||
        !sheet.columns.every((column, index) => rows[0][index] === column)) {
        return { status: "schema_mismatch" };
      }
    }
    return { status: "ready" };
  } catch (error) {
    return { status: error instanceof SheetsConnectionError ? error.status : "read_failed" };
  }
}

const HTTP_STATUS: Record<SheetsConnectionStatus, number> = {
  ready: 200, not_signed_in: 401, no_club: 403, forbidden: 403, needs_setup: 200,
  not_configured: 503, database_error: 503, authorization_required: 409,
  read_failed: 502, schema_mismatch: 409, unavailable: 503,
};

/** 與正式 Route Handler 共用，離線測試只替換後端依賴。沒有測試模式開關。 */
export async function handleSheetsConnectionStatus(request: Request, deps: SheetsConnectionDeps): Promise<Response> {
  const responseHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
  if (request.method !== "GET") {
    return Response.json({ status: "method_not_allowed" }, { status: 405, headers: { ...responseHeaders, Allow: "GET" } });
  }
  // 此 API 不接受任何查詢參數，避免誤接前端的社團、試算表或憑證。
  if (new URL(request.url).search !== "") {
    return Response.json({ status: "invalid_request" }, { status: 400, headers: responseHeaders });
  }
  const result = await checkSheetsConnection(request.headers, deps);
  return Response.json({ status: result.status }, { status: HTTP_STATUS[result.status], headers: responseHeaders });
}
