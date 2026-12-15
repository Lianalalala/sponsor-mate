// 讀社團試算表的①廠商、②活動、③往來紀錄，給匯入預覽和寫入前的重新檢查使用（D-025）。
// 內部函式：呼叫端須先完成 session、公關長、社團綁定的檢查，並用社團 OAuth 建立 client。
//
// 第 1 列標題、第 2 列說明，資料從第 3 列開始。標題對不上就停下來（不猜欄位）；
// 整列空白的略過；有內容卻沒有 ID 的列也停下來，因為寫入時要靠 ID 對應，不能猜。

import {
  EVENT_COLUMNS,
  RECORD_COLUMNS,
  VENDOR_COLUMNS,
  type ExistingEvent,
  type ExistingRecord,
  type ExistingVendor,
} from "../washing/write-plan.ts";
import { isContactMethod } from "../washing/contact.ts";
import { SHEET_NAMES } from "./schema.ts";
import { SheetsError, type SheetCell } from "./transport.ts";

export interface ExistingReadClient {
  readValues(range: string): Promise<SheetCell[][]>;
}

export interface ExistingSheetData {
  vendors: ExistingVendor[];
  events: ExistingEvent[];
  records: ExistingRecord[];
  /** ①廠商ID → 試算表列號；寫入時更新既有廠商要用 */
  vendorRows: Record<string, number>;
  /** ①廠商ID → 匯入合併時要用、但 ExistingVendor 沒有的欄位（備註、聯絡備註只往後加，D-041） */
  vendorDetails: Record<string, VendorDetails>;
}

export interface VendorDetails {
  phone: string;
  title: string;
  industry: string;
  contactNote: string;
  notes: string;
  /** 「資料來源」欄，例如「Excel 匯入｜IMP-…」；「補寫剩下的」用來找某一批已寫入的廠商 */
  dataSource: string;
}

type SheetKey = "vendors" | "events" | "records";

const LABEL: Record<SheetKey, string> = {
  vendors: SHEET_NAMES.vendors,
  events: SHEET_NAMES.events,
  records: SHEET_NAMES.records,
};

/** 給公關長看的錯誤：只有分頁名稱和列號，不含儲存格內容 */
export class ExistingSheetError extends SheetsError {
  readonly sheet: string;
  readonly rowNumber: number | null;

  constructor(sheet: string, rowNumber: number | null, problem: string) {
    super("schema_mismatch", "not_attempted");
    this.name = "ExistingSheetError";
    this.sheet = sheet;
    this.rowNumber = rowNumber;
    this.message = rowNumber === null ? `「${sheet}」${problem}` : `「${sheet}」第 ${rowNumber} 列${problem}`;
  }
}

const text = (cell: SheetCell | undefined): string => (cell === undefined ? "" : String(cell).trim());
const orNull = (value: string): string | null => (value === "" ? null : value);

/** 核對標題，回傳每一筆資料列（欄名 → 文字）與列號 */
function rowsOf<C extends string>(
  key: SheetKey,
  table: SheetCell[][],
  columns: readonly C[],
  idColumn: C,
): { rowNumber: number; cells: Record<C, string> }[] {
  const sheet = LABEL[key];
  const headers = table[0] ?? [];
  if (headers.length !== columns.length || !columns.every((column, index) => headers[index] === column)) {
    throw new ExistingSheetError(sheet, null, "的標題列和系統的欄位不一樣，請不要修改標題列或欄位順序。");
  }
  const result: { rowNumber: number; cells: Record<C, string> }[] = [];
  table.slice(2).forEach((row, index) => {
    const rowNumber = index + 3;
    if (row.length > columns.length) throw new ExistingSheetError(sheet, rowNumber, "超出系統的欄位，請核對試算表。");
    const cells = Object.fromEntries(columns.map((column, i) => [column, text(row[i])])) as Record<C, string>;
    if (columns.every((column) => cells[column] === "")) return;
    if (cells[idColumn] === "") throw new ExistingSheetError(sheet, rowNumber, `沒有「${idColumn}」，請補上或刪除這一列。`);
    result.push({ rowNumber, cells });
  });
  const seen = new Set<string>();
  for (const { rowNumber, cells } of result) {
    if (seen.has(cells[idColumn])) throw new ExistingSheetError(sheet, rowNumber, `的「${idColumn}」和前面重複。`);
    seen.add(cells[idColumn]);
  }
  return result;
}

export function parseExistingSheets(tables: Record<SheetKey, SheetCell[][]>): ExistingSheetData {
  const vendorRowsRead = rowsOf("vendors", tables.vendors, VENDOR_COLUMNS, "廠商ID");
  const vendorRows = Object.fromEntries(vendorRowsRead.map(({ rowNumber, cells }) => [cells.廠商ID, rowNumber]));
  const vendors = vendorRowsRead.map(({ cells }) => ({
    id: cells.廠商ID,
    name: cells.廠商名稱,
    email: orNull(cells.Email),
    contactMethod: isContactMethod(cells.主要聯絡方式) ? cells.主要聯絡方式 : null,
    contactInfo: cells.主要聯絡資訊,
    contactPerson: orNull(cells.聯絡窗口),
    otherChannels: orNull(cells.其他聯絡管道),
    stopContact: cells.廠商主動要求停止聯絡 === "是",
  }));
  const events = rowsOf("events", tables.events, EVENT_COLUMNS, "活動ID").map(({ cells }) => ({
    id: cells.活動ID,
    name: cells.活動名稱,
    status: cells.活動狀態,
  }));
  const records = rowsOf("records", tables.records, RECORD_COLUMNS, "往來ID").map(({ cells }) => ({
    id: cells.往來ID,
    vendorId: cells.廠商ID,
    eventId: cells.活動ID,
  }));
  const vendorDetails = Object.fromEntries(vendorRowsRead.map(({ cells }) => [cells.廠商ID, {
    phone: cells.電話,
    title: cells.窗口職稱,
    industry: cells.產業類別,
    contactNote: cells.聯絡備註,
    notes: cells.備註,
    dataSource: cells.資料來源,
  }]));
  return { vendors, events, records, vendorRows, vendorDetails };
}

/** 三個分頁各讀一次（整頁，才看得到超出的欄位）；任何一頁失敗就整個失敗，不回傳部分資料 */
export async function readExistingSheets(client: ExistingReadClient): Promise<ExistingSheetData> {
  const [vendors, events, records] = await Promise.all([
    client.readValues(`'${SHEET_NAMES.vendors}'`),
    client.readValues(`'${SHEET_NAMES.events}'`),
    client.readValues(`'${SHEET_NAMES.records}'`),
  ]);
  return parseExistingSheets({ vendors, events, records });
}
