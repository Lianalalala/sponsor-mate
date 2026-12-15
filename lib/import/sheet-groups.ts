// 確認欄位「一頁看完全部」（GOAL-FIX F2）的規則。純函式，瀏覽器和測試都可以用。
//
// - 欄位名稱相同的分頁／檔案合成一組，共用一組欄位對應
// - 看起來像範例或說明的分頁，預設不匯入，並寫出原因（使用者可以自己勾回來）

/** 欄位名稱比對時忽略空白與大小寫 */
const normalize = (header: string) => header.replace(/\s+/g, "").toLowerCase();

export interface HeaderGroup {
  /** 這一組的分頁／檔案在原陣列的位置（依原順序） */
  indices: number[];
}

/** 欄位名稱（含順序）完全相同的分到同一組；組的順序依第一次出現 */
export function groupByHeaders(sheets: readonly { headers: readonly string[] }[]): HeaderGroup[] {
  const groups = new Map<string, HeaderGroup>();
  sheets.forEach((sheet, index) => {
    const key = JSON.stringify(sheet.headers.map(normalize));
    const group = groups.get(key) ?? { indices: [] };
    group.indices.push(index);
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** 名稱像範例、說明、測試的分頁（中英文） */
const EXAMPLE_NAME = /(example|sample|demo|template|readme|instruction|範例|示範|說明|範本|樣本|測試|test)/i;
/** 資料列這麼少，通常是範例或說明 */
export const FEW_ROWS = 2;

/**
 * 看起來像範例或說明的分頁：回傳原因（畫面直接顯示），不像就回傳 null。
 * 只有一個分頁／檔案時不判斷（使用者就是要匯入這一個）。
 */
export function exampleReason(
  sheet: { sheetName: string | null; source: string; rows: readonly unknown[] },
  total: number,
): string | null {
  if (total <= 1) return null;
  const name = sheet.sheetName ?? sheet.source;
  if (EXAMPLE_NAME.test(name)) return `名稱「${name}」看起來是範例或說明`;
  if (sheet.rows.length <= FEW_ROWS) return `只有 ${sheet.rows.length} 列資料，看起來是範例或說明`;
  return null;
}

/** 每個分頁／檔案預設要不要匯入：像範例的不勾；全部都像範例時全部勾（避免什麼都沒選） */
export function defaultSelection(sheets: readonly { sheetName: string | null; source: string; rows: readonly unknown[] }[]): boolean[] {
  const picks = sheets.map((sheet) => exampleReason(sheet, sheets.length) === null);
  return picks.some(Boolean) ? picks : sheets.map(() => true);
}

/**
 * 整理失敗的說法（不提「第幾批」）：「有 12 列沒整理好（第 101–150 列）」。
 * 多個來源時列號各自從頭算，所以也帶上來源名稱。
 */
export function failedRowsText(failed: readonly { first: number; last: number; source?: string }[], multipleSources = false): string {
  const rows = failed.reduce((n, b) => n + b.last - b.first + 1, 0);
  const ranges = failed.map((b) => {
    const range = b.first === b.last ? `第 ${b.first} 列` : `第 ${b.first}–${b.last} 列`;
    return multipleSources && b.source ? `${b.source} ${range}` : range;
  });
  return `有 ${rows} 列沒整理好（${ranges.join("、")}）`;
}
