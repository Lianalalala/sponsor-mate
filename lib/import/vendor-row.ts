// 匯入舊資料第 3 步「清洗、拆解聯絡資訊」：把舊表的一列整理成一家廠商的候選資料（D-041）。
// 純函式：AI 拆好的結果由呼叫端傳入（只有「混合，交給 AI 拆」的欄才需要 AI），這裡不連任何外部服務。
//
// 規則全部由程式算：
// - 有效 Email 由程式直接選；同一格多個 Email 取第一個，其他放進「其他聯絡管道」
// - Email 欄有內容但格式無效：Email 留空，原文寫進「聯絡備註」
// - 主要聯絡方式：有效 Email → Email；否則 AI 的判斷（原文找得到才採用）；否則有電話 → 電話；都沒有就留空＝待確認（D-024）
// - 停止聯絡：看狀態欄和備註欄（detectStopContact），寧可多抓

import { resolveContactMethod, type ContactMethod } from "../washing/contact.ts";
import { cleanDate } from "../washing/date.ts";
import { cleanEmail } from "../washing/email.ts";
import { EMPTY_INTERPRETATION, guardInterpretation, type RowInterpretation } from "../washing/interpretation.ts";
import { cleanVendorName } from "../washing/pipeline.ts";
import { detectStopContact } from "../washing/status.ts";
import { PHONE, type ColumnTarget } from "./column-map.ts";
import { legacyNoteLine } from "./notes.ts";

/** 舊表的一列（已去掉空白列和完全相同的列） */
export interface SourceRow {
  /** 這次匯入裡唯一的代號；從舊資料封存區讀回來的列用暫存ID */
  id: string;
  /** 原檔的列號（第 1 列是標題） */
  rowNumber: number;
  /** 例如「歷屆廠商.xlsx｜工作表1」 */
  source: string;
  /** 欄位名稱（rawKeys）→ 原文 */
  raw: Record<string, string>;
  /** 從舊資料封存區讀回來的列才有 */
  stagingId?: string;
}

/** 整理好的一列，之後分類、寫進廠商名單 */
export interface VendorCandidate {
  id: string;
  rowNumber: number;
  source: string;
  raw: Record<string, string>;
  vendorName: string | null;
  email: string | null;
  phone: string;
  /** LINE、IG、官網、多出來的 Email／電話，用「；」分隔 */
  otherChannels: string;
  contactPerson: string;
  title: string;
  industry: string;
  /** 主要聯絡方式；null＝待確認 */
  contactMethod: ContactMethod | null;
  /** 主要聯絡方式不是 Email 時的聯絡資訊 */
  contactInfo: string;
  /** 例如無效 Email 的原文 */
  contactNote: string;
  /** 舊表「備註」欄 */
  notes: string;
  /** 寫進備註的舊活動、舊狀態、舊日期 */
  legacy: { event: string; status: string; date: string | null; dateRaw: string };
  stopContact: boolean;
  /** 從舊資料封存區讀回來的列才有 */
  stagingId?: string;
}

/** 這一列要不要送 AI 拆（只有混合欄有內容、而且不是單純一個 Email 才要） */
export interface AiCells {
  id: string;
  contact: string;
}

const EMAIL_ONLY = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/;

function cellsOf(row: SourceRow, targets: Record<string, ColumnTarget>, target: ColumnTarget): string[] {
  return Object.entries(targets)
    .filter(([, t]) => t === target)
    .map(([key]) => (row.raw[key] ?? "").trim())
    .filter((value) => value !== "");
}

const joinCells = (values: string[]) => values.join("；");
const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

/** 需要 AI 拆的列（混合欄裡不只一個 Email） */
export function aiCellsFor(rows: SourceRow[], targets: Record<string, ColumnTarget>): AiCells[] {
  return rows.flatMap((row) => {
    const contact = joinCells(cellsOf(row, targets, "混合聯絡"));
    const text = contact.normalize("NFKC").trim();
    return text === "" || EMAIL_ONLY.test(text) ? [] : [{ id: row.id, contact }];
  });
}

const comparable = (text: string) => text.normalize("NFKC").replace(/[\s,]/g, "");

const PHONE_ALL = new RegExp(PHONE.source, "gu");
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 把一格混合的聯絡資料拆成 Email、電話、其他（剩下的文字，例如 LINE ID、IG、官網）；程式規則，不用 AI */
export function splitContact(text: string): { emails: string[]; phones: string[]; other: string } {
  const emails = cleanEmail(text).candidates;
  let rest = text;
  for (const email of emails) rest = rest.replace(new RegExp(escape(email), "giu"), " ");
  const phones = [...rest.matchAll(PHONE_ALL)].map((m) => m[0].trim());
  for (const phone of phones) rest = rest.replace(phone, " ");
  const other = rest
    .replace(/(e-?mail|email|mail|信箱|電話|手機|tel|phone)\s*[:：]?/giu, " ")
    .split(/\s+[/／]\s+|[\n;；,，、|]+/u)
    .map((part) => part.replace(/^[\s:：\-–—/／]+|[\s:：\-–—/／]+$/gu, ""))
    .filter((part) => /[\p{L}\p{N}]/u.test(part))
    .join("；");
  return { emails, phones, other };
}

/** 整理一列。ai 是這一列 AI 拆好的結果；沒有混合欄或沒送 AI 時傳 null */
export function washVendorRow(
  row: SourceRow,
  targets: Record<string, ColumnTarget>,
  ai: RowInterpretation | null,
): VendorCandidate {
  const read = (target: ColumnTarget) => joinCells(cellsOf(row, targets, target));
  const mixed = read("混合聯絡");
  // 其他管道可能是好幾段用「；」接起來：每一段都要在原文找得到才留下（防呆，跟 guardInterpretation 同一個原則）
  const aiOther = (ai?.otherChannels ?? "")
    .split("；")
    .map((part) => part.trim())
    .filter((part) => part && comparable(mixed).includes(comparable(part)))
    .join("；");
  const guarded = guardInterpretation({ ...(ai ?? EMPTY_INTERPRETATION), otherChannels: null }, mixed, "").value;

  const emails: string[] = [];
  const phones: string[] = [];
  const others: string[] = [];
  const invalidEmails: string[] = [];

  for (const value of cellsOf(row, targets, "Email")) {
    const checked = cleanEmail(value);
    if (checked.candidates.length > 0) emails.push(...checked.candidates);
    else invalidEmails.push(value);
  }
  for (const value of cellsOf(row, targets, "電話")) phones.push(value);
  for (const value of cellsOf(row, targets, "其他聯絡管道")) others.push(value);
  if (mixed) {
    const parts = splitContact(mixed);
    emails.push(...parts.emails);
    phones.push(...parts.phones);
    // AI 拆得出來就用 AI 的「其他管道」（已確認原文找得到），否則用程式拆剩的文字
    const rest = aiOther || parts.other;
    if (rest) others.push(rest);
  }

  const emailList = unique(emails.map((e) => e.toLowerCase()));
  const phoneList = unique(phones);
  const email = emailList[0] ?? null;
  const phone = phoneList[0] ?? "";
  const otherChannels = unique([
    ...emailList.slice(1).map((e) => `其他 Email：${e}`),
    ...phoneList.slice(1).map((p) => `其他電話：${p}`),
    ...others,
  ]).join("；");

  const choice = resolveContactMethod(
    email ? cleanEmail(email) : cleanEmail(""),
    guarded.contactMethod,
    guarded.contactInfo,
  );
  let contactMethod = choice.method;
  let contactInfo = choice.info;
  if (contactMethod === null && phone) {
    contactMethod = "電話";
    contactInfo = phone;
  }

  const statusRaw = read("舊狀態");
  const notesRaw = read("備註");
  const noteCells = Object.entries(targets)
    .filter(([, t]) => t === "備註")
    .map(([key]) => ({ label: key, value: row.raw[key] ?? "" }));
  // 舊表備註欄的內容用【舊資料】格式寫進廠商備註（notes.ts）
  const notes = legacyNoteLine(noteCells) ?? "";
  const dateRaw = read("舊日期");
  const contactPerson = read("聯絡窗口") || guarded.contactPerson || "";

  return {
    id: row.id,
    rowNumber: row.rowNumber,
    source: row.source,
    raw: row.raw,
    vendorName: cleanVendorName(read("廠商名稱")),
    email,
    phone,
    otherChannels,
    contactPerson,
    title: read("窗口職稱"),
    industry: read("產業類別"),
    contactMethod,
    contactInfo,
    contactNote: invalidEmails.length > 0 ? `Email 格式無效（原文）：${invalidEmails.join("；")}` : "",
    notes,
    legacy: { event: read("舊活動"), status: statusRaw, date: cleanDate(dateRaw).iso, dateRaw },
    stopContact: detectStopContact(statusRaw, notesRaw),
    ...(row.stagingId ? { stagingId: row.stagingId } : {}),
  };
}

/** 瀏覽器送回來、AI 拆出來的欄位 */
export type AiFields = Pick<VendorCandidate, "contactMethod" | "contactInfo" | "contactPerson" | "otherChannels">;

/**
 * 伺服器寫入前重算：程式規則的部分一律用原文重算，只沿用瀏覽器送來的 AI 結果，
 * 而且 AI 結果還要再通過一次「原文找得到」的防呆。不相信瀏覽器算好的其他欄位。
 */
export function rewashWithAi(row: SourceRow, targets: Record<string, ColumnTarget>, fields: AiFields | null): VendorCandidate {
  const ai: RowInterpretation | null = fields
    ? {
        ...EMPTY_INTERPRETATION,
        contactMethod: fields.contactMethod && fields.contactMethod !== "Email" ? fields.contactMethod : null,
        contactInfo: fields.contactInfo || null,
        contactPerson: fields.contactPerson || null,
        otherChannels: fields.otherChannels || null,
      }
    : null;
  return washVendorRow(row, targets, ai);
}

/** 有沒有任何聯絡資訊（結果頁「沒有聯絡方式」用） */
export function hasAnyContact(row: Pick<VendorCandidate, "email" | "phone" | "otherChannels" | "contactInfo">): boolean {
  return Boolean(row.email || row.phone || row.otherChannels || row.contactInfo);
}
