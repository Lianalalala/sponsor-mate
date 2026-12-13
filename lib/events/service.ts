// 活動的伺服器端功能（12/11）：讀活動列表、建立活動（上傳企劃書到社團雲端＋寫②）、改活動狀態。
// 表單的 API 和 Agent 的工具都呼叫這裡（D-034）。只能在伺服器端 import。
// 呼叫端要先確認登入者是這個社團的公關長；試算表 ID、雲端資料夾 ID 一律從資料庫查。

import { getClubTokenProvider } from "../club-connect/deps.ts";
import { withClubToken } from "../club-connect/fresh-token.ts";
import { getDb } from "../db/index.ts";
import { createFolder, DriveError, fileExists, findOrCreateFolder, moveInto, uploadFile } from "../drive/files.ts";
import { openClubSheet } from "../import/club-sheet.ts";
import { EVENT_STATUSES, SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsError, type SheetCell } from "../sheets/transport.ts";
import { EVENT_COLUMNS } from "../washing/write-plan.ts";
import { buildEventRow, eventKey, nextEventId, nextProposalVersion, type EventInput, type EventStatus } from "./input.ts";

export const ROOT_FOLDER_NAME = "最強一人公關部";

export class EventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventError";
  }
}

export interface Lead {
  id: string;
  email: string;
  clubId: string;
}

export interface EventRow {
  id: string;
  name: string;
  date: string;
  deadline: string;
  status: string;
  summary: string;
  needs: string;
  proposalVersion: string;
  proposalLink: string;
  /** 在試算表裡的列號（第 1 列標題、第 2 列說明，資料從第 3 列開始） */
  rowNumber: number;
}

async function openSheet(lead: Lead) {
  const sheet = await openClubSheet({ id: lead.id, email: lead.email, name: "", role: "pr_lead", clubId: lead.clubId });
  if (sheet.status === "no_spreadsheet") throw new EventError("還沒有社團資料庫，請先建立。");
  if (sheet.status !== "ok") throw new EventError("系統還沒設定好，請聯絡專案開發者。");
  return sheet;
}

function friendly(error: unknown): never {
  if (error instanceof EventError) throw error;
  if (process.env.NODE_ENV !== "production") {
    // 本機開發時印出 Google 回應的狀態碼與錯誤類型（不含 token 或試算表內容），方便除錯
    const e = error as { name?: string; code?: string; status?: number; writeOutcome?: string; message?: string };
    console.error("events: Google 存取失敗（開發用細節）", e?.name, e?.code, e?.status, e?.writeOutcome, e?.message);
  }
  if ((error instanceof SheetsError || error instanceof DriveError) && error.code === "authorization") {
    throw new EventError("社團 Google 帳號的授權無法使用，請聯絡專案開發者。");
  }
  console.error("events: Google 存取失敗", error instanceof Error ? error.name : "unknown");
  throw new EventError("暫時無法存取社團雲端，請稍後再試。");
}

const col = (name: (typeof EVENT_COLUMNS)[number]) => EVENT_COLUMNS.indexOf(name);
const text = (cell: SheetCell | undefined) => (cell === undefined || cell === null ? "" : String(cell).trim());
const letter = (index: number) => String.fromCharCode(65 + index);

export async function listEvents(lead: Lead): Promise<EventRow[]> {
  const { client } = await openSheet(lead);
  let values: SheetCell[][];
  try {
    values = await client.readValues(`'${SHEET_NAMES.events}'`);
  } catch (error) {
    friendly(error);
  }
  return values
    .slice(2)
    .map((row, i) => ({
      id: text(row[col("活動ID")]),
      name: text(row[col("活動名稱")]),
      date: text(row[col("活動日期")]),
      deadline: text(row[col("招商截止日")]),
      status: text(row[col("活動狀態")]),
      summary: text(row[col("活動簡介")]),
      needs: text(row[col("合作需求")]),
      proposalVersion: text(row[col("企劃書版本")]),
      proposalLink: text(row[col("企劃書連結")]),
      rowNumber: i + 3,
    }))
    .filter((event) => event.id !== "");
}

/** 社團雲端的「最強一人公關部」資料夾：沒有（或被刪了）就建一個，順便把社團資料庫試算表放進去 */
async function ensureRootFolder(lead: Lead, token: string, spreadsheetId: string): Promise<string> {
  const db = getDb();
  const club = await db.selectFrom("club").select("drive_folder_id").where("id", "=", lead.clubId).executeTakeFirst();
  if (club?.drive_folder_id && (await fileExists(token, club.drive_folder_id))) return club.drive_folder_id;
  const folderId = await createFolder(token, ROOT_FOLDER_NAME);
  await db.updateTable("club").set({ drive_folder_id: folderId }).where("id", "=", lead.clubId).execute();
  try {
    await moveInto(token, spreadsheetId, folderId);
  } catch {
    // 搬不進去不影響建立活動；試算表留在原位
  }
  return folderId;
}

/** 已建好的試算表「活動狀態」下拉更新成最新選項（12/11 新增「招商結束」「活動結束」）；失敗不影響主流程 */
async function refreshStatusDropdown(token: string, spreadsheetId: string): Promise<void> {
  try {
    const meta = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title)`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) },
    ).then((r) => (r.ok ? r.json() : null));
    const sheet = meta?.sheets?.find((s: { properties?: { title?: string } }) => s.properties?.title === SHEET_NAMES.events);
    const sheetId = sheet?.properties?.sheetId;
    if (typeof sheetId !== "number") return;
    const index = col("活動狀態");
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [{ setDataValidation: {
          range: { sheetId, startRowIndex: 2, startColumnIndex: index, endColumnIndex: index + 1 },
          rule: { condition: { type: "ONE_OF_LIST", values: EVENT_STATUSES.map((v) => ({ userEnteredValue: v })) }, strict: true, showCustomUi: true },
        } }],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // 下拉選單只是方便手動編輯，更新失敗不擋建立活動
  }
}

export interface CreatedEvent {
  id: string;
  name: string;
  proposalLink: string;
}

export async function createEvent(lead: Lead, input: EventInput, proposal: { fileName: string; bytes: Uint8Array }): Promise<CreatedEvent> {
  const { client, spreadsheetId } = await openSheet(lead);
  const provider = getClubTokenProvider();
  if (!provider) throw new EventError("系統還沒設定好，請聯絡專案開發者。");
  try {
    const events = await listEvents(lead);
    if (events.some((e) => e.status !== "歷史" && eventKey(e.name) === eventKey(input.name))) {
      throw new EventError(`已經有一個叫「${input.name}」的活動了`);
    }
    const { uploaded, token } = await withClubToken(lead.clubId, async (token) => {
      const root = await ensureRootFolder(lead, token, spreadsheetId);
      let parent = root;
      for (const part of [...input.folderPath, input.name]) parent = await findOrCreateFolder(token, part, parent);
      const uploaded = await uploadFile(token, {
        name: `${input.name}_企劃書_v1.pdf`,
        mimeType: "application/pdf",
        parentId: parent,
        bytes: proposal.bytes,
      });
      return { uploaded, token };
    });
    const id = nextEventId(events.map((e) => e.id));
    const row = buildEventRow(id, input, { version: "v1", link: uploaded.link }, { email: lead.email, at: new Date().toISOString() });
    await client.appendRows(`'${SHEET_NAMES.events}'`, [EVENT_COLUMNS.map((c) => row[c])]);
    await refreshStatusDropdown(token, spreadsheetId);
    return { id, name: input.name, proposalLink: uploaded.link };
  } catch (error) {
    friendly(error);
  }
}

export async function updateEventStatus(lead: Lead, eventId: string, status: EventStatus): Promise<void> {
  const { client } = await openSheet(lead);
  try {
    const events = await listEvents(lead);
    const event = events.find((e) => e.id === eventId);
    if (!event) throw new EventError("找不到這個活動，請重新整理頁面。");
    if (event.status === "歷史") throw new EventError("過去活動的狀態不能修改。");
    const at = new Date().toISOString();
    await client.updateRanges([
      { range: `'${SHEET_NAMES.events}'!${letter(col("活動狀態"))}${event.rowNumber}`, values: [[status]] },
      { range: `'${SHEET_NAMES.events}'!${letter(col("最後更新時間"))}${event.rowNumber}:${letter(col("最後更新人"))}${event.rowNumber}`, values: [[at, lead.email]] },
    ]);
  } catch (error) {
    friendly(error);
  }
}

export interface EventEdit {
  name: string;
  date: string;
  deadline: string | null;
  summary: string;
  needs: string;
}

/**
 * 編輯活動（12/11）：改名稱、日期、招商截止日、活動簡介、合作需求；可以順便上傳新版企劃書。
 * 新版企劃書存成下一個版本（舊版留在雲端不刪），②的企劃書版本與連結改成新版。
 */
export async function updateEvent(
  lead: Lead,
  eventId: string,
  edit: EventEdit,
  proposal: { bytes: Uint8Array } | null,
): Promise<{ proposalVersion: string; proposalLink: string }> {
  const { client, spreadsheetId } = await openSheet(lead);
  const provider = getClubTokenProvider();
  if (!provider) throw new EventError("系統還沒設定好，請聯絡專案開發者。");
  try {
    const events = await listEvents(lead);
    const event = events.find((e) => e.id === eventId);
    if (!event) throw new EventError("找不到這個活動，請重新整理頁面。");
    if (event.status === "歷史") throw new EventError("過去活動不能修改。");
    if (events.some((e) => e.id !== eventId && e.status !== "歷史" && eventKey(e.name) === eventKey(edit.name))) {
      throw new EventError(`已經有一個叫「${edit.name}」的活動了`);
    }
    let version = event.proposalVersion;
    let link = event.proposalLink;
    if (proposal) {
      const nextVersion = nextProposalVersion(event.proposalVersion);
      const uploaded = await withClubToken(lead.clubId, async (token) => {
        const root = await ensureRootFolder(lead, token, spreadsheetId);
        const folder = await findOrCreateFolder(token, edit.name, root);
        return uploadFile(token, {
          name: `${edit.name}_企劃書_${nextVersion}.pdf`,
          mimeType: "application/pdf",
          parentId: folder,
          bytes: proposal.bytes,
        });
      });
      version = nextVersion;
      link = uploaded.link;
    }
    const at = new Date().toISOString();
    const row = event.rowNumber;
    const cell = (name: (typeof EVENT_COLUMNS)[number]) => `'${SHEET_NAMES.events}'!${letter(col(name))}${row}`;
    await client.updateRanges([
      // 活動名稱～企劃書連結是連續的欄位（B～H），一次寫
      { range: `${cell("活動名稱")}:${letter(col("企劃書連結"))}${row}`, values: [[edit.name, edit.date, edit.deadline ?? "", edit.summary, edit.needs, version, link]] },
      { range: `${cell("最後更新時間")}:${letter(col("最後更新人"))}${row}`, values: [[at, lead.email]] },
    ]);
    return { proposalVersion: version, proposalLink: link };
  } catch (error) {
    friendly(error);
  }
}
