// 首頁「社團資料庫」區塊要顯示什麼。
//
// 1. provisionNotice：按下「建立資料庫」導回 /onboarding/database 後，依 ?sheet=<狀態>／?sheet_error=<代碼> 顯示固定訊息。
//    網址上的代碼使用者可以自己改，所以只認得清單裡的代碼，其他一律不顯示，也不會把網址內容印到畫面上。
// 2. spreadsheetPanel：依資料庫裡的狀態（不是網址）決定顯示按鈕、試算表連結，還是「建立中／等核對」。

import type { ProvisioningState } from "../sheets/provisioning.ts";
import type { ProvisionErrorCode, ProvisionNoticeStatus } from "./flow.ts";

export type ProvisionNotice = { kind: "success" | "info" | "error"; message: string };

const STATUS_NOTICES: Record<ProvisionNoticeStatus, ProvisionNotice> = {
  ready: { kind: "success", message: "社團資料庫已建立，試算表在社團帳號的 Google 雲端硬碟裡。" },
  in_progress: { kind: "info", message: "資料庫正在建立中，請過一分鐘後重新整理這個頁面。" },
  needs_review: {
    kind: "error",
    message:
      "建立資料庫時發生狀況，系統已暫停，不會再自動建立。請先看看社團帳號的 Google 雲端硬碟裡有沒有新的試算表（不要刪除），再聯絡專案開發者核對。",
  },
};

const ERROR_MESSAGES: Record<ProvisionErrorCode, string> = {
  not_configured: "建立資料庫的功能還沒設定完成，請聯絡專案開發者。",
  not_signed_in: "請先登入，再建立資料庫。",
  forbidden: "只有這個社團的公關長可以建立資料庫。",
  session_unavailable: "暫時無法確認你的登入狀態，資料庫沒有建立，請稍後再試。",
  state_unavailable: "暫時讀不到社團資料，資料庫沒有建立，請稍後再試。",
  club_not_found: "找不到你的社團資料，請聯絡專案開發者。",
  invalid_state: "社團的資料庫紀錄對不上，系統已暫停建立，請聯絡專案開發者核對。",
  authorization_failed:
    "無法使用社團 Google 帳號的授權，資料庫沒有建立。授權可能已失效，請聯絡專案開發者。",
  bad_request: "這次的請求無效，請回到首頁重新操作。",
  unexpected: "建立資料庫時發生錯誤，請先不要重按，聯絡專案開發者核對。",
};

export function provisionNotice(params: {
  sheet?: string | string[];
  sheet_error?: string | string[];
}): ProvisionNotice | null {
  const status = params.sheet;
  if (typeof status === "string" && Object.hasOwn(STATUS_NOTICES, status)) {
    return STATUS_NOTICES[status as ProvisionNoticeStatus];
  }
  const code = params.sheet_error;
  if (typeof code === "string" && Object.hasOwn(ERROR_MESSAGES, code)) {
    return { kind: "error", message: ERROR_MESSAGES[code as ProvisionErrorCode] };
  }
  return null;
}

export type SpreadsheetPanel =
  | { kind: "ready"; url: string }
  | { kind: "in_progress" }
  | { kind: "needs_review" }
  | { kind: "can_create" };

const SHEET_ID = /^[A-Za-z0-9_-]+$/;

/** 社團已綁定的試算表優先；有未完成的作業時不顯示按鈕（再按也不會重建，但會讓人以為可以） */
export function spreadsheetPanel(state: ProvisioningState): SpreadsheetPanel {
  if (state.spreadsheetId !== null && SHEET_ID.test(state.spreadsheetId)) {
    return { kind: "ready", url: `https://docs.google.com/spreadsheets/d/${state.spreadsheetId}/edit` };
  }
  if (state.operation?.status === "in_progress") return { kind: "in_progress" };
  if (state.operation) return { kind: "needs_review" };
  return { kind: "can_create" };
}
