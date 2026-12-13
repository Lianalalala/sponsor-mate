// 新增一家廠商到①（12/12 範圍變更：原本 12/11 定「新增廠商暫不開放」）。只能在伺服器端 import。
// Agent 的「新增廠商」確認卡與「廠商」頁的手動表單共用這裡。
//
// 規則（程式判斷，不交給 AI）：
// ・廠商名稱必填；Email 有填就要是有效格式
// ・跟①既有廠商同名（忽略大小寫、全半形、空白）或同 Email → 擋下，不自動合併（D-023）
// ・名稱互相包含的列為「相似廠商」提醒，不擋
// ・廠商ID 接在①最大的 V- 編號後面；寫入用 RAW，避免以 = 開頭的內容被當成公式
// 已知限制：兩人同時新增可能拿到同一個 ID（第一版先不處理）。

import { openClubSheet } from "../import/club-sheet.ts";
import { readExistingSheets } from "../sheets/existing-read.ts";
import { SHEET_NAMES } from "../sheets/schema.ts";
import { VENDOR_COLUMNS, type VendorColumn } from "../washing/write-plan.ts";
import { checkNewVendor, checkVendorUpdate, type NewVendorInput, type VendorCheck, type VendorPatch, type VendorPreview, type VendorUpdateCheck } from "./check.ts";

export { checkNewVendor, type NewVendorInput, type VendorCheck, type VendorPatch, type VendorPreview, type VendorUpdateCheck };

export class VendorAddError extends Error {
  constructor(message: string) { super(message); this.name = "VendorAddError"; }
}

async function openVendors(lead: { id: string; email: string; clubId: string }) {
  const sheet = await openClubSheet({ ...lead, name: "", role: "pr_lead" });
  if (sheet.status !== "ok") throw new VendorAddError(sheet.status === "no_spreadsheet" ? "還沒有社團資料庫，請先建立。" : "系統還沒設定好，請聯絡專案開發者。");
  const data = await readExistingSheets(sheet.client);
  return { client: sheet.client, vendorRows: data.vendorRows, vendors: data.vendors.map((v) => ({ id: v.id, name: v.name, email: v.email })) };
}

const letter = (index: number) => String.fromCharCode(65 + index);

/** 讀①那一家目前的整列，並確認那一列的廠商ID 沒變（避免有人插列後改到別家） */
async function readVendorRow(lead: { id: string; email: string; clubId: string }, id: string) {
  const opened = await openVendors(lead);
  const rowNumber = opened.vendorRows[id];
  if (!rowNumber) throw new VendorAddError(`①裡找不到廠商 ${id}。`);
  const range = `'${SHEET_NAMES.vendors}'!A${rowNumber}:${letter(VENDOR_COLUMNS.length - 1)}${rowNumber}`;
  const cells = (await opened.client.readValues(range))[0] ?? [];
  const current = Object.fromEntries(VENDOR_COLUMNS.map((c, i) => [c, cells[i] === undefined || cells[i] === null ? "" : String(cells[i])])) as Record<VendorColumn, string>;
  if (current.廠商ID !== id) throw new VendorAddError("社團資料庫剛剛有變動，請重新整理後再試。");
  return { ...opened, rowNumber, current, others: opened.vendors.filter((v) => v.id !== id) };
}

/** 只檢查、不寫入：給修改確認卡和表單預覽用 */
export async function previewVendorUpdate(lead: { id: string; email: string; clubId: string }, id: string, patch: VendorPatch): Promise<VendorUpdateCheck> {
  const { current, others } = await readVendorRow(lead, id);
  return checkVendorUpdate(current, patch, others, { now: new Date().toISOString(), by: lead.email });
}

/** 寫入前重新讀那一列再檢查一次，只寫有變動的格子 */
export async function updateVendor(lead: { id: string; email: string; clubId: string }, id: string, patch: VendorPatch) {
  const { client, rowNumber, current, others } = await readVendorRow(lead, id);
  const checked = checkVendorUpdate(current, patch, others, { now: new Date().toISOString(), by: lead.email });
  if (!checked.ok) throw new VendorAddError(checked.message);
  await client.updateRanges(Object.entries(checked.cells).map(([column, value]) => ({
    range: `'${SHEET_NAMES.vendors}'!${letter(VENDOR_COLUMNS.indexOf(column as VendorColumn))}${rowNumber}`,
    values: [[value as string]],
  })));
  return checked;
}

/** 只檢查、不寫入：給確認卡和表單預覽用 */
export async function previewVendor(lead: { id: string; email: string; clubId: string }, input: NewVendorInput): Promise<VendorCheck> {
  const { vendors } = await openVendors(lead);
  return checkNewVendor(input, vendors, { now: new Date().toISOString(), by: lead.email });
}

/** 寫入前用最新的①再檢查一次（預覽之後可能有人改過），通過才新增 */
export async function addVendor(lead: { id: string; email: string; clubId: string }, input: NewVendorInput): Promise<VendorPreview> {
  const { client, vendors } = await openVendors(lead);
  const checked = checkNewVendor(input, vendors, { now: new Date().toISOString(), by: lead.email });
  if (!checked.ok) throw new VendorAddError(checked.message);
  await client.appendRows(`'${SHEET_NAMES.vendors}'`, [VENDOR_COLUMNS.map((c) => checked.row[c])]);
  return checked.preview;
}
