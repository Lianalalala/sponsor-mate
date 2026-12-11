// 匯入廠商與聯絡方式（12/11 Liana、蘇定：先只匯入廠商和聯絡方式，不匯入過去活動與往來紀錄；
// 公關長只確認「欄位對應」一次，之後整批寫入①，不逐筆人工覆核）。
//
// 規則全部由程式算（不呼叫 AI）：
// - 沒有廠商名稱的列跳過
// - 檔案裡名稱完全相同的列（忽略大小寫、全半形、空白）合併成一家：每個欄位取第一個有值的；多出來的 Email 放進「其他聯絡管道」
// - ①裡已經有同名廠商 → 不新增、不改動（避免蓋掉現有資料）
// - 名稱只是相似、不完全相同 → 當成不同廠商，各寫一筆
// - 主要聯絡方式（D-024）：有有效 Email → Email；否則有電話 → 電話；否則有其他聯絡管道 → 其他；都沒有就空白（待確認）
// 純函式，不連試算表，方便測試。

import { cleanEmail } from "../washing/email.ts";
import type { RawTable } from "../washing/pipeline.ts";
import { cleanVendorName } from "../washing/pipeline.ts";
import { importSourceLabel, type SheetRow, type VendorColumn } from "../washing/write-plan.ts";

/** 公關長可以對應的欄位；只有廠商名稱必填 */
export const IMPORT_FIELDS = ["廠商名稱", "聯絡方式", "Email", "電話", "其他聯絡管道", "聯絡窗口", "窗口職稱", "產業類別", "備註"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
/** 欄位 → 來源檔的第幾欄（0 起算）；null＝不匯入這個欄位 */
export type FieldMapping = Record<ImportField, number | null>;

const HINTS: Record<ImportField, string[]> = {
  廠商名稱: ["廠商名稱", "廠商", "公司名稱", "公司", "店家", "品牌", "企業", "名稱", "vendor", "company", "brand"],
  // 混合欄位：一格裡可能同時有 Email、電話、LINE，每一格自動拆開（splitContact）
  聯絡方式: ["聯絡方式", "聯絡資訊", "聯繫方式", "聯絡資料", "contact"],
  產業類別: ["產業", "類別", "行業", "類型", "industry", "category"],
  聯絡窗口: ["聯絡窗口", "窗口", "聯絡人", "負責人", "contact person", "contact name"],
  窗口職稱: ["職稱", "職位", "title", "position"],
  Email: ["email", "e-mail", "mail", "信箱", "電子郵件"],
  電話: ["電話", "手機", "phone", "tel", "mobile"],
  其他聯絡管道: ["其他聯絡", "line", "ig", "instagram", "facebook", "fb", "messenger", "官網", "網站", "website", "表單"],
  備註: ["備註", "註記", "note", "remark", "memo"],
};

const norm = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

/**
 * 先依欄位名稱猜；名稱猜不到的，再看內容：大多是 Email 或電話的欄當成「聯絡方式」（每格自動拆開）。
 * 同一欄只會被用一次；都猜不到就是 null（不匯入）。
 */
export function guessMapping(headers: string[], sampleRows: string[][] = []): FieldMapping {
  const mapping = Object.fromEntries(IMPORT_FIELDS.map((f) => [f, null])) as FieldMapping;
  const used = new Set<number>();
  for (const field of IMPORT_FIELDS) {
    for (const hint of HINTS[field]) {
      const index = headers.findIndex((h, i) => !used.has(i) && norm(h).includes(norm(hint)));
      if (index !== -1) {
        mapping[field] = index;
        used.add(index);
        break;
      }
    }
  }
  const hasContact = mapping.聯絡方式 !== null || mapping.Email !== null || mapping.電話 !== null;
  if (!hasContact && sampleRows.length > 0) {
    const index = headers.findIndex((_, i) => {
      if (used.has(i)) return false;
      const cells = sampleRows.map((row) => (row[i] ?? "").trim()).filter(Boolean);
      const contactLike = cells.filter((c) => /@/.test(c) || PHONE.test(c)).length;
      return cells.length > 0 && contactLike / cells.length >= 0.5;
    });
    if (index !== -1) mapping.聯絡方式 = index;
  }
  return mapping;
}

// 台灣常見電話寫法：09xx-xxx-xxx、02-1234-5678、(02)1234-5678、+886 9xx…
const PHONE = /(?:\+?886[-\s]?9\d{2}|09\d{2})[-\s]?\d{3}[-\s]?\d{3}|(?:\+?886[-\s]?|\(?0\d{1,2}\)?[-\s]?)\d{3,4}[-\s]?\d{4}/u;
const PHONE_ALL = new RegExp(PHONE.source, "gu");

/** 把一格混合的聯絡資料拆成 Email、電話、其他（剩下的文字，例如 LINE ID、IG、官網） */
export function splitContact(text: string): { emails: string[]; phones: string[]; other: string } {
  const emails = cleanEmail(text).candidates;
  let rest = text;
  for (const email of emails) rest = rest.replace(new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"), " ");
  const phones = [...rest.matchAll(PHONE_ALL)].map((m) => m[0].trim());
  for (const phone of phones) rest = rest.replace(phone, " ");
  // 去掉只剩標點或「Email：」「電話：」這類標籤的殘渣
  const other = rest
    .replace(/(e-?mail|email|mail|信箱|電話|手機|tel|phone)\s*[:：]?/giu, " ")
    .split(/\s+[/／]\s+|[\n;；,，、|]+/u)
    .map((part) => part.replace(/^[\s:：\-–—/／]+|[\s:：\-–—/／]+$/gu, ""))
    .filter((part) => /[\p{L}\p{N}]/u.test(part))
    .join("；");
  return { emails, phones, other };
}

export function validateMapping(mapping: unknown, columnCount: number): FieldMapping | null {
  if (typeof mapping !== "object" || mapping === null) return null;
  const out = {} as FieldMapping;
  const used = new Set<number>();
  for (const field of IMPORT_FIELDS) {
    const value = (mapping as Record<string, unknown>)[field];
    if (value === null || value === undefined) {
      out[field] = null;
      continue;
    }
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= columnCount || used.has(value as number)) return null;
    used.add(value as number);
    out[field] = value as number;
  }
  return out.廠商名稱 === null ? null : out;
}

/** 比對同一家廠商用的名稱鍵：忽略大小寫、全半形、空白 */
export function vendorKey(name: string): string {
  return norm(name);
}

export interface ImportBatchInfo {
  batchId: string;
  createdAt: string;
  createdBy: string;
}

export interface VendorImportResult {
  create: SheetRow<VendorColumn>[];
  stats: {
    /** 檔案裡的資料列（不含標題） */
    totalRows: number;
    /** 會新增到①的廠商數 */
    created: number;
    /** 因為同名被合併掉的列數 */
    mergedRows: number;
    /** 沒有廠商名稱、跳過的列數 */
    skippedNoName: number;
    /** ①已經有同名廠商、跳過的家數 */
    skippedExisting: number;
  };
}

interface Draft {
  name: string;
  fields: Partial<Record<ImportField, string>>;
  emails: string[];
  phones: string[];
  otherChannels: string[];
}

const join = (values: string[]) => [...new Set(values.filter(Boolean))].join("；");

function nextVendorIds(existingIds: string[]): () => string {
  let max = 0;
  for (const id of existingIds) {
    const match = /^V-(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return () => `V-${String(++max).padStart(4, "0")}`;
}

export function planVendorImport(
  table: RawTable,
  mapping: FieldMapping,
  existing: { id: string; name: string }[],
  batch: ImportBatchInfo,
): VendorImportResult {
  const cell = (row: string[], field: ImportField) => {
    const index = mapping[field];
    return index === null ? "" : (row[index] ?? "").trim();
  };
  const existingKeys = new Set(existing.map((v) => vendorKey(v.name)));
  const drafts = new Map<string, Draft>();
  const skippedExistingKeys = new Set<string>();
  let skippedNoName = 0;
  let mergedRows = 0;

  for (const row of table.rows) {
    if (row.every((c) => (c ?? "").trim() === "")) continue;
    const name = cleanVendorName(cell(row, "廠商名稱"));
    if (!name) {
      skippedNoName += 1;
      continue;
    }
    const key = vendorKey(name);
    if (existingKeys.has(key)) {
      skippedExistingKeys.add(key);
      continue;
    }
    let draft = drafts.get(key);
    if (draft) mergedRows += 1;
    else {
      draft = { name, fields: {}, emails: [], phones: [], otherChannels: [] };
      drafts.set(key, draft);
    }
    for (const field of ["產業類別", "聯絡窗口", "窗口職稱", "備註"] as const) {
      const value = cell(row, field);
      if (value && !draft.fields[field]) draft.fields[field] = value;
    }
    const emailRaw = cell(row, "Email");
    if (emailRaw) {
      const checked = cleanEmail(emailRaw);
      if (checked.candidates.length > 0) draft.emails.push(...checked.candidates);
      else draft.otherChannels.push(emailRaw); // 例如只寫了網址，當成其他聯絡管道保留
    }
    const phoneRaw = cell(row, "電話");
    if (phoneRaw) draft.phones.push(phoneRaw);
    const other = cell(row, "其他聯絡管道");
    if (other) draft.otherChannels.push(other);
    const mixed = cell(row, "聯絡方式");
    if (mixed) {
      const parts = splitContact(mixed);
      draft.emails.push(...parts.emails);
      draft.phones.push(...parts.phones);
      if (parts.other) draft.otherChannels.push(parts.other);
    }
  }

  const nextId = nextVendorIds(existing.map((v) => v.id));
  const create: SheetRow<VendorColumn>[] = [];
  for (const draft of drafts.values()) {
    const emails = [...new Set(draft.emails)];
    const email = emails[0] ?? "";
    const phones = [...new Set(draft.phones)];
    const phone = phones[0] ?? "";
    const others = join([...emails.slice(1), ...phones.slice(1), ...draft.otherChannels]);
    const [method, info] = email ? ["Email", ""] : phone ? ["電話", phone] : others ? ["其他", others] : ["", ""];
    create.push({
      廠商ID: nextId(),
      廠商名稱: draft.name,
      產業類別: draft.fields.產業類別 ?? "",
      聯絡窗口: draft.fields.聯絡窗口 ?? "",
      窗口職稱: draft.fields.窗口職稱 ?? "",
      主要聯絡方式: method,
      主要聯絡資訊: info,
      Email: email,
      電話: phone,
      其他聯絡管道: others,
      聯絡備註: "",
      廠商主動要求停止聯絡: "否",
      備註: draft.fields.備註 ?? "",
      資料來源: importSourceLabel(batch.batchId),
      最後更新時間: batch.createdAt,
      最後更新人: batch.createdBy,
    });
  }

  return {
    create,
    stats: {
      totalRows: table.rows.filter((row) => row.some((c) => (c ?? "").trim() !== "")).length,
      created: create.length,
      mergedRows,
      skippedNoName,
      skippedExisting: skippedExistingKeys.size,
    },
  };
}
