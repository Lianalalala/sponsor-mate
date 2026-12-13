// 內部 HTTP 實作。應用程式一律由 ./index.ts 的 server-only 入口使用。
// 這裡不讀環境變數、不保存 token，也不自動重試寫入。

export type SheetCell = string | number | boolean;
export type SheetsErrorCode =
  | "invalid_input"
  | "authorization"
  | "request_failed"
  | "invalid_response"
  | "schema_mismatch";

export class SheetsError extends Error {
  readonly code: SheetsErrorCode;
  readonly writeOutcome: "not_attempted" | "rejected" | "unknown";
  readonly status?: number;
  /**
   * 失敗原因的短代號，只給 log 用：HTTP 錯誤是 Google 回的 reason（例如 rateLimitExceeded、
   * PERMISSION_DENIED）；fetch 例外是例外的 name（例如 AbortError、TimeoutError、TypeError）。
   * 只收英數字、底線、點，不收任何說明文字。
   */
  readonly reason?: string;

  constructor(
    code: SheetsErrorCode,
    writeOutcome: "not_attempted" | "rejected" | "unknown",
    status?: number,
    reason?: string,
  ) {
    // 不保留 Google 回應、原始例外、token 或儲存格內容。
    super(`Sheets 操作失敗（${code}）；寫入狀態：${writeOutcome}`);
    this.name = "SheetsError";
    this.code = code;
    this.writeOutcome = writeOutcome;
    this.status = status;
    this.reason = safeReason(reason);
  }
}

/** 只接受像代號的字串；其他（含中文、空白、網址、過長）一律丟掉，避免把回應內容帶進 log */
function safeReason(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(value) ? value : undefined;
}

/**
 * 從 Google 的錯誤回應只挑出 reason 代號。格式：
 * { error: { status: "PERMISSION_DENIED", errors: [{ reason }], details: [{ reason }] } }
 * 依序取 errors[0].reason → details 裡第一個 reason → error.status。
 */
async function googleReason(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    const error = isRecord(body) ? body.error : undefined;
    if (!isRecord(error)) return undefined;
    const fromList = (list: unknown) => Array.isArray(list)
      ? list.map((item) => isRecord(item) ? safeReason(item.reason) : undefined).find(Boolean)
      : undefined;
    return fromList(error.errors) ?? fromList(error.details) ?? safeReason(error.status);
  } catch {
    return undefined;
  }
}

/** 給 log 用的錯誤摘要：只有 code、status、reason，不含 token、回應內容或儲存格內容 */
export function describeSheetsError(error: unknown) {
  if (!(error instanceof SheetsError)) return { code: "unknown" };
  return { code: error.code, status: error.status, reason: error.reason };
}

export interface SheetsConnection {
  // 必須由伺服器查得已授權的社團綁定，不接受前端指定試算表或 token。
  spreadsheetId: string;
  // 每次操作都呼叫；由社團 OAuth 層供應仍有效的 access token。
  getAccessToken: () => Promise<string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCell(value: unknown): value is SheetCell {
  return typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value));
}

/** 僅供 server-only 入口及離線測試使用；不代表已完成成員／社團授權。 */
export function createSheetsTransport(connection: SheetsConnection, fetcher: typeof fetch) {
  const spreadsheetId = connection.spreadsheetId;
  if (typeof spreadsheetId !== "string" || !/^[A-Za-z0-9_-]+$/.test(spreadsheetId)) {
    throw new SheetsError("invalid_input", "not_attempted");
  }

  async function request(
    range: string,
    rows?: SheetCell[][],
    batch?: { range: string; values: SheetCell[][] }[],
  ): Promise<Record<string, unknown>> {
    if (batch === undefined && (typeof range !== "string" || range.trim() === "")) {
      throw new SheetsError("invalid_input", "not_attempted");
    }

    let token: string;
    try {
      token = await connection.getAccessToken();
      if (typeof token !== "string" || token.trim() === "" || /[\r\n]/.test(token)) throw new Error();
    } catch {
      throw new SheetsError("authorization", "not_attempted");
    }

    const writing = rows !== undefined || batch !== undefined;
    const url = new URL(
      batch !== undefined
        ? `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`
        : `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}${writing ? ":append" : ""}`,
    );
    if (batch !== undefined) {
      // 參數放在 body；一樣用 RAW，舊資料裡 = 開頭的內容不會變成公式
    } else if (writing) {
      url.searchParams.set("valueInputOption", "RAW");
      url.searchParams.set("insertDataOption", "INSERT_ROWS");
      url.searchParams.set("includeValuesInResponse", "false");
    } else {
      url.searchParams.set("majorDimension", "ROWS");
    }

    let response: Response;
    try {
      response = await fetcher(url, {
        method: writing ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(writing ? { "Content-Type": "application/json" } : {}),
        },
        body: batch !== undefined
          ? JSON.stringify({ valueInputOption: "RAW", includeValuesInResponse: false,
            data: batch.map((item) => ({ range: item.range, majorDimension: "ROWS", values: item.values })) })
          : writing ? JSON.stringify({ range, majorDimension: "ROWS", values: rows }) : undefined,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      // 超時／斷線可能發生在 Google 已完成寫入之後，不能直接重送。
      // 只留例外的 name（例如 AbortError），不留訊息或原始例外。
      throw new SheetsError("request_failed", writing ? "unknown" : "not_attempted", undefined,
        error instanceof Error ? error.name : undefined);
    }

    if (!response.ok) {
      const outcome = !writing ? "not_attempted" :
        response.status >= 500 || response.status === 408 ? "unknown" : "rejected";
      throw new SheetsError(
        response.status === 401 || response.status === 403 ? "authorization" : "request_failed",
        outcome,
        response.status,
        await googleReason(response),
      );
    }

    try {
      const result: unknown = await response.json();
      if (!isRecord(result)) throw new Error();
      return result;
    } catch {
      throw new SheetsError("invalid_response", writing ? "unknown" : "not_attempted");
    }
  }

  return {
    /** Google 會省略尾端空白格／列；保持原樣，不補列或跳過中間空列。 */
    async readValues(range: string): Promise<SheetCell[][]> {
      const result = await request(range);
      const values = result.values === undefined ? [] : result.values;
      if (typeof result.range !== "string" || !Array.isArray(values) ||
        !values.every((row) => Array.isArray(row) && row.every(isCell))) {
        throw new SheetsError("invalid_response", "not_attempted");
      }
      return values;
    },

    /** 低階新增：呼叫端須先完成權限、確認、批次去重與併發控制。 */
    async appendRows(range: string, rows: readonly (readonly SheetCell[])[]) {
      if (!Array.isArray(rows) || rows.length === 0 ||
        !Array.from(rows).every((row) => Array.isArray(row) && row.length > 0 && Array.from(row).every(isCell))) {
        throw new SheetsError("invalid_input", "not_attempted");
      }
      const snapshot = rows.map((row) => [...row]);
      const result = await request(range, snapshot);
      const updates = result.updates;
      if (result.spreadsheetId !== spreadsheetId || !isRecord(updates) ||
        updates.updatedRows !== snapshot.length ||
        typeof updates.updatedRange !== "string" || updates.updatedRange === "") {
        throw new SheetsError("invalid_response", "unknown");
      }
      return { updatedRange: updates.updatedRange, updatedRows: snapshot.length };
    },

    /**
     * 低階覆寫指定儲存格（RAW，一次請求）。呼叫端須先完成權限、確認、批次去重與併發控制，
     * 並自行確定每個範圍對到正確的列。
     */
    async updateRanges(data: readonly { range: string; values: readonly (readonly SheetCell[])[] }[]) {
      if (!Array.isArray(data) || data.length === 0 || !Array.from(data).every((item) =>
        typeof item?.range === "string" && item.range.trim() !== "" && Array.isArray(item.values) &&
        item.values.length > 0 && Array.from(item.values).every((row) =>
          Array.isArray(row) && row.length > 0 && Array.from(row).every(isCell)))) {
        throw new SheetsError("invalid_input", "not_attempted");
      }
      // Array.isArray 會把 readonly 陣列收窄成 any[]，這裡明確標回型別
      const items: readonly { range: string; values: readonly (readonly SheetCell[])[] }[] = data;
      const snapshot = items.map((item) => ({
        range: item.range,
        values: item.values.map((row) => [...row]),
      }));
      const cells = snapshot.reduce((sum, item) => sum + item.values.reduce((n, row) => n + row.length, 0), 0);
      const result = await request("", undefined, snapshot);
      if (result.spreadsheetId !== spreadsheetId || result.totalUpdatedCells !== cells) {
        throw new SheetsError("invalid_response", "unknown");
      }
      return { updatedCells: cells };
    },
  };
}
