import "server-only";

import { getClubTokenProvider } from "../club-connect/deps.ts";
import { getCurrentUser } from "../current-member.ts";
import { createSheetsClient } from "./index.ts";
import { readClubSheetBinding } from "./connection-db.ts";
import {
  checkSheetsConnection,
  handleSheetsConnectionStatus,
  resolveSheetsConnection,
  type SheetsConnectionDeps,
} from "./connection-core.ts";

export { SheetsConnectionError } from "./connection-core.ts";
export type { SheetsConnectionResult, SheetsConnectionStatus, SheetsReader } from "./connection-core.ts";

const deps: SheetsConnectionDeps = {
  getCurrentUser,
  readBinding: readClubSheetBinding,
  getTokenProvider: getClubTokenProvider,
  createClient: createSheetsClient,
};

/** 可信 Session → Neon 社團綁定 → 社團 OAuth。每個 request 重新取得，不可跨 request 快取。 */
export function getSheetsConnection(requestHeaders: Headers) {
  return resolveSheetsConnection(requestHeaders, deps);
}

/** ready 代表這次已讀回並核對五個分頁的標題列，不代表已驗證寫入或寄信。 */
export function getSheetsConnectionStatus(requestHeaders: Headers) {
  return checkSheetsConnection(requestHeaders, deps);
}

export function getSheetsConnectionStatusResponse(request: Request) {
  return handleSheetsConnectionStatus(request, deps);
}
