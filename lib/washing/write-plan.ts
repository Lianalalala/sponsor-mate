// 試算表欄位與「資料來源」標籤（D-025、D-041）。廠商、寄信、活動、匯入都靠這裡的欄位順序讀寫。
// 12/13 匯入改版後，逐列確認與寫活動紀錄、往來紀錄的計畫已拿掉；匯入的寫入計畫在 lib/import/vendor-plan.ts。
// 這裡不連任何外部服務。

import type { ContactMethod } from "./contact.ts";

// 欄位順序照共用資料夾「sponsor-mate 資料表骨架」；①含 D-024 新增的三欄
export const VENDOR_COLUMNS = [
  "廠商ID",
  "廠商名稱",
  "產業類別",
  "聯絡窗口",
  "窗口職稱",
  "主要聯絡方式",
  "主要聯絡資訊",
  "Email",
  "電話",
  "其他聯絡管道",
  "聯絡備註",
  "廠商主動要求停止聯絡",
  "備註",
  "資料來源",
  "最後更新時間",
  "最後更新人",
] as const;

export const EVENT_COLUMNS = [
  "活動ID",
  "活動名稱",
  "活動日期",
  "招商截止日",
  "活動簡介",
  "合作需求",
  "企劃書版本",
  "企劃書連結",
  "活動狀態",
  "資料來源",
  "最後更新時間",
  "最後更新人",
] as const;

export const RECORD_COLUMNS = [
  "往來ID",
  "廠商ID",
  "廠商名稱",
  "活動ID",
  "活動名稱",
  "負責組員",
  "聯絡狀態",
  "處理決策",
  "寄信次數",
  "最後寄信時間",
  "合作備註",
  "合作承諾",
  "成果連結",
  "待補資料",
  "資料來源",
  "最後更新時間",
  "最後更新人",
  "現金金額（NTD）",
  "實物品項",
  "實物數量",
  "單位",
] as const;

export type VendorColumn = (typeof VENDOR_COLUMNS)[number];
export type EventColumn = (typeof EVENT_COLUMNS)[number];
export type RecordColumn = (typeof RECORD_COLUMNS)[number];
export type SheetRow<C extends string> = Record<C, string | number>;

/** ②「活動狀態」新增的選項：舊資料匯入時補建的活動 */
export const HISTORY_EVENT_STATUS = "歷史";
/** ①②③的「資料來源」：帶批次編號，之後才找得到這批寫了哪些列（12/4 定案，為「繼續寫入」鋪路） */
export function importSourceLabel(batchId: string): string {
  return `Excel 匯入｜${batchId}`;
}

export interface ExistingVendor {
  id: string;
  name: string;
  email: string | null;
  contactMethod: ContactMethod | null;
  contactInfo: string;
  contactPerson: string | null;
  otherChannels: string | null;
  stopContact: boolean;
}

export interface ExistingEvent {
  id: string;
  name: string;
  /** 籌備中／招商中／招商結束／活動結束／歷史 */
  status: string;
}

export interface ExistingRecord {
  id: string;
  vendorId: string;
  eventId: string;
}
