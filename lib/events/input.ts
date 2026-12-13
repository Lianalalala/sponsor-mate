// 建立活動（12/11）：表單和 Agent 共用同一套檢查與寫入規則（D-034：按鈕與 Agent 對話共用同一套功能）。
// 這裡是純函式：檢查輸入、產生活動ID、組出②的一列。不連試算表、不連雲端硬碟。

import { EVENT_STATUSES } from "../sheets/schema.ts";
import type { EventColumn, SheetRow } from "../washing/write-plan.ts";

export type EventStatus = (typeof EVENT_STATUSES)[number];
/** 建立新活動時能選的狀態（「歷史」只給匯入的過去活動用） */
export const NEW_EVENT_STATUSES = EVENT_STATUSES.filter((s) => s !== "歷史");

export const EVENT_NAME_MAX = 60;
export const EVENT_TEXT_MAX = 2000;
export const PROPOSAL_MAX_BYTES = 10 * 1024 * 1024;

export interface EventInput {
  name: string;
  date: string;
  deadline: string | null;
  status: EventStatus;
  summary: string;
  needs: string;
  /** 社團雲端「最強一人公關部」底下的子資料夾路徑，例如 ["上學期"]；空的就直接放在活動名稱的資料夾 */
  folderPath: string[];
}

export type EventCheck = { ok: true; input: EventInput } | { ok: false; message: string };

const clean = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").replace(/[\t ]+/gu, " ").trim() : "");
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const invisible = /[\p{Cc}\p{Cf}]/u;

export function validateEventInput(raw: Record<string, unknown>): EventCheck {
  const name = clean(raw.name);
  if (!name) return { ok: false, message: "請填活動名稱" };
  if (invisible.test(name) || [...name].length > EVENT_NAME_MAX) return { ok: false, message: `活動名稱最多 ${EVENT_NAME_MAX} 個字，而且不能有看不見的字元` };
  if (/[\\/]/u.test(name)) return { ok: false, message: "活動名稱不能有斜線（會被當成資料夾）" };
  const date = clean(raw.date);
  if (!validDate(date)) return { ok: false, message: "請填活動日期（例如 2026-12-20）" };
  const deadlineRaw = clean(raw.deadline);
  const deadline = deadlineRaw === "" ? null : deadlineRaw;
  if (deadline !== null && !validDate(deadline)) return { ok: false, message: "招商截止日的格式不對（例如 2026-12-10）" };
  if (deadline !== null && deadline > date) return { ok: false, message: "招商截止日不能晚於活動日期" };
  const statusRaw = clean(raw.status) || "籌備中";
  if (!(NEW_EVENT_STATUSES as readonly string[]).includes(statusRaw)) return { ok: false, message: "活動狀態只能是籌備中、招商中、招商結束或活動結束" };
  const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
  const needs = typeof raw.needs === "string" ? raw.needs.trim() : "";
  if (summary.length > EVENT_TEXT_MAX || needs.length > EVENT_TEXT_MAX) return { ok: false, message: `活動簡介、合作需求各最多 ${EVENT_TEXT_MAX} 字` };
  const folderPath = clean(raw.folderPath)
    .split(/[/／]/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (folderPath.length > 3) return { ok: false, message: "資料夾最多三層" };
  if (folderPath.some((part) => invisible.test(part) || [...part].length > 50)) return { ok: false, message: "資料夾名稱太長或有看不見的字元" };
  return { ok: true, input: { name, date, deadline, status: statusRaw as EventStatus, summary, needs, folderPath } };
}

export function nextEventId(existingIds: string[]): string {
  let max = 0;
  for (const id of existingIds) {
    const match = /^E-(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `E-${String(max + 1).padStart(4, "0")}`;
}

/** 活動名稱比對（忽略大小寫、全半形、空白），避免同一個活動建兩次 */
export const eventKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

export function buildEventRow(
  id: string,
  input: EventInput,
  proposal: { version: string; link: string },
  by: { email: string; at: string },
): SheetRow<EventColumn> {
  return {
    活動ID: id,
    活動名稱: input.name,
    活動日期: input.date,
    招商截止日: input.deadline ?? "",
    活動簡介: input.summary,
    合作需求: input.needs,
    企劃書版本: proposal.version,
    企劃書連結: proposal.link,
    活動狀態: input.status,
    資料來源: "系統建立",
    最後更新時間: by.at,
    最後更新人: by.email,
  };
}

/** 上傳的企劃書：只收 PDF，最大 10 MB；用檔頭判斷，不只看副檔名 */
export function checkProposalFile(name: string, bytes: Uint8Array): string | null {
  if (bytes.length === 0) return "請上傳企劃書";
  if (bytes.length > PROPOSAL_MAX_BYTES) return "企劃書最大 10 MB";
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  if (!isPdf || !/\.pdf$/iu.test(name)) return "企劃書請上傳 PDF 檔";
  return null;
}

/** 下一個企劃書版本：v1 → v2；看不懂就從 v2 開始 */
export function nextProposalVersion(current: string): string {
  const match = /^v(\d+)$/i.exec(current.trim());
  return `v${match ? Number(match[1]) + 1 : 2}`;
}
