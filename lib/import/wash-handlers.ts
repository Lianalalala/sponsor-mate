// 匯入舊資料的兩支清洗 API（D-041）。只能在伺服器端 import；權限由 washingEndpoint 先檢查。
//
//   POST /api/import/analyze  讀檔（每個分頁），回傳欄位名稱、整份資料列、每欄的對應提案（AI 建議＋程式驗證）
//   POST /api/import/run      清洗一段列（瀏覽器每批約 50 列），回傳整理好的列，不寫入
//
// 檔案只在記憶體裡處理，不寫進硬碟、不存資料庫。錯誤紀錄只記錯誤類型，不記內容。

import type { LanguageModel } from "ai";

import { getWashingModel } from "../ai/model.ts";
import { interpretCells } from "../washing/ai.ts";
import { readUpload, UserFacingError } from "../washing/http.ts";
import type { RowInterpretation } from "../washing/interpretation.ts";
import { suggestColumnTargets } from "./ai-columns.ts";
import { isValidSourceMap, proposeColumns, rawKeys, type ColumnSuggestion, type SourceMap } from "./column-map.ts";
import { aiCellsFor, washVendorRow, type SourceRow } from "./vendor-row.ts";

export const MAX_RUN_ROWS = 60;
const MAX_SHEETS = 20;
const ROW_ID = /^[A-Za-z0-9_-]{1,80}$/;

export interface WashModels {
  suggest(headers: string[], rows: string[][]): Promise<ColumnSuggestion[]>;
  interpret(cells: { rowNumber: number; contact: string; sponsorship: string }[]): Promise<{
    interpretations: Map<number, RowInterpretation>;
    missingRows: number[];
  }>;
}

export function realModels(model: LanguageModel = getWashingModel()): WashModels {
  return {
    suggest: (headers, rows) => suggestColumnTargets(model, headers, rows),
    interpret: (cells) => interpretCells(model, cells),
  };
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** 第 2 步：讀檔、提出欄位對應。AI 沒回應時不擋下，改用欄位名稱猜（全部放 A 區） */
export async function analyzeImport(request: Request, models: WashModels = realModels()): Promise<Response> {
  const upload = await readUpload(request);
  if (upload.sheets.length > MAX_SHEETS) throw new UserFacingError(`一個檔案最多 ${MAX_SHEETS} 個分頁，請分開上傳。`);
  const sheets = [];
  for (const { sheetName, table } of upload.sheets) {
    let suggestions: ColumnSuggestion[] | null = null;
    try {
      suggestions = await models.suggest(table.headers, table.rows);
    } catch (error) {
      console.error("import analyze: AI 欄位對應失敗，改用欄位名稱猜", error instanceof Error ? error.name : "unknown");
    }
    sheets.push({
      sheetName,
      source: sheetName ? `${upload.fileName}｜${sheetName}` : upload.fileName,
      headers: table.headers,
      keys: rawKeys(table.headers),
      firstRowNumber: table.firstDataRowNumber ?? 2,
      rows: table.rows,
      proposals: proposeColumns(table.headers, table.rows, suggestions),
      aiAvailable: suggestions !== null,
    });
  }
  return json({ fileName: upload.fileName, sheets });
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 驗證一批要清洗的列；格式不對就丟 UserFacingError */
export function parseRunInput(body: unknown): { map: SourceMap; rows: SourceRow[] } {
  const bad = () => new UserFacingError("這批資料的格式不正確，請重新整理頁面再試。");
  if (!record(body) || !isValidSourceMap(body.map)) throw bad();
  const map = body.map;
  const keys = new Set(map.keys);
  if (!Array.isArray(body.rows) || body.rows.length === 0 || body.rows.length > MAX_RUN_ROWS) throw bad();
  const ids = new Set<string>();
  const rows: SourceRow[] = body.rows.map((row: unknown) => {
    if (!record(row) || typeof row.id !== "string" || !ROW_ID.test(row.id) || ids.has(row.id)) throw bad();
    if (!Number.isSafeInteger(row.rowNumber) || (row.rowNumber as number) < 1 || !record(row.raw)) throw bad();
    if (row.stagingId !== undefined && (typeof row.stagingId !== "string" || !ROW_ID.test(row.stagingId))) throw bad();
    const raw: Record<string, string> = {};
    for (const [key, value] of Object.entries(row.raw)) {
      if (!keys.has(key) || typeof value !== "string" || value.length > 5000) throw bad();
      raw[key] = value;
    }
    ids.add(row.id);
    return {
      id: row.id,
      rowNumber: row.rowNumber as number,
      source: map.source,
      raw,
      ...(typeof row.stagingId === "string" ? { stagingId: row.stagingId } : {}),
    };
  });
  return { map, rows };
}

/**
 * 第 3 步：清洗一批列。只有「混合，交給 AI 拆」的欄才呼叫 AI。
 * AI 整批失敗 → 502（瀏覽器自動重試一次）；AI 漏回的列放進 failedIds，其他列照常回傳。
 */
export async function runImportBatch(request: Request, models: WashModels = realModels()): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new UserFacingError("這批資料的格式不正確，請重新整理頁面再試。");
  }
  const { map, rows } = parseRunInput(body);
  const targets = Object.fromEntries(map.keys.map((key, i) => [key, map.targets[i]]));

  const cells = aiCellsFor(rows, targets);
  const indexOf = new Map(rows.map((row, i) => [row.id, i]));
  let interpretations = new Map<number, RowInterpretation>();
  const failedIds: string[] = [];
  if (cells.length > 0) {
    let result;
    try {
      result = await models.interpret(cells.map((cell) => ({ rowNumber: indexOf.get(cell.id)!, contact: cell.contact, sponsorship: "" })));
    } catch (error) {
      console.error("import run: AI 拆解失敗", error instanceof Error ? error.name : "unknown");
      return json({ ok: false, code: "ai_failed", message: "AI 沒有回應，這批稍後會再試一次。" }, 502);
    }
    interpretations = result.interpretations;
    for (const index of result.missingRows) failedIds.push(rows[index].id);
  }

  const failed = new Set(failedIds);
  const candidates = rows
    .filter((row) => !failed.has(row.id))
    .map((row) => washVendorRow(row, targets, interpretations.get(indexOf.get(row.id)!) ?? null));
  return json({ ok: true, candidates, failedIds });
}
