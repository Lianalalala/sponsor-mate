// 匯入舊資料的分類（D-041）。純函式，瀏覽器和伺服器都可以用；伺服器寫入前一定重算一次。
//
// - 空白列、完全相同的列：程式自動去除，記下去除了幾列
// - 缺廠商名稱 → 不匯入（留在舊資料封存區，不算待處理）
// - 疑似重複（同名或名稱互相包含；同 Email 但名稱不同的另成一組；匯入資料彼此之間，以及跟廠商名單既有廠商）→ 疑似重複頁，由公關長決定
// - 其他有廠商名稱的列 → 直接寫進廠商名單
//
// 疑似重複組依難易度分三區（D-023 經 D-041 修改）：
//   A 名稱相同、資料一致　B 名稱相同、資料有差異（給預設值）　C 名稱相似（不給預設）
// 程式只分組、給預設值，一律不自動合併。

import type { ContactMethod } from "../washing/contact.ts";
import { looksLikeSameVendor, vendorNameKey } from "../washing/duplicates.ts";
import type { ExistingVendor } from "../washing/write-plan.ts";
import type { SourceRow, VendorCandidate } from "./vendor-row.ts";

/** 廠商名單裡既有的一家；備註、聯絡備註合併時只往後加 */
export interface ImportExistingVendor extends ExistingVendor {
  phone: string;
  title: string;
  industry: string;
  contactNote: string;
  notes: string;
}

// ---------- 去除空白列、完全相同的列 ----------

export interface PreparedSource {
  rows: SourceRow[];
  blankRows: number;
  /** 跟前面某一列完全相同、被去除的列數 */
  exactDuplicates: number;
}

/** 同一個來源裡，所有欄位（去掉前後空白）都一樣的列只留第一列 */
export function prepareSource(
  source: string,
  keys: string[],
  rows: string[][],
  firstRowNumber = 2,
  idPrefix = "R",
): PreparedSource {
  const seen = new Set<string>();
  const out: SourceRow[] = [];
  let blankRows = 0;
  let exactDuplicates = 0;
  rows.forEach((cells, index) => {
    const values = keys.map((_, column) => (cells[column] ?? "").trim());
    if (values.every((value) => value === "")) {
      blankRows += 1;
      return;
    }
    const signature = values.join("\u0000");
    if (seen.has(signature)) {
      exactDuplicates += 1;
      return;
    }
    seen.add(signature);
    const rowNumber = firstRowNumber + index;
    out.push({
      id: `${idPrefix}${rowNumber}`,
      rowNumber,
      source,
      raw: Object.fromEntries(keys.map((key, column) => [key, cells[column] ?? ""])),
    });
  });
  return { rows: out, blankRows, exactDuplicates };
}

// ---------- 疑似重複分組 ----------

/** 合併時要選一個值的欄位；其他聯絡管道、聯絡備註、備註是合在一起，不用選 */
export const MERGE_FIELDS = ["廠商名稱", "Email", "電話", "主要聯絡方式", "聯絡窗口", "窗口職稱", "產業類別"] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];

export type DuplicateZone = "A" | "B" | "C";

export interface FieldOption {
  value: string;
  label: string;
  /** 這個值來自哪裡，例如「第 4 列」「廠商名單（V-0003）」 */
  from: string[];
}

export interface FieldConflict {
  field: MergeField;
  options: FieldOption[];
  /** 預設值（B 區才有）；C 區是 null，要公關長選 */
  defaultValue: string | null;
}

export interface DuplicateGroup {
  /** DUP-01…，同一次分組內唯一 */
  code: string;
  /** 成員（排序後）組成的簽章：前後兩次請求比對是不是同一組 */
  signature: string;
  zone: DuplicateZone;
  rowIds: string[];
  /** 這一組裡廠商名單既有的廠商 */
  existing: ImportExistingVendor[];
  evidence: string[];
  conflicts: FieldConflict[];
}

export interface Classification {
  direct: VendorCandidate[];
  groups: DuplicateGroup[];
  noName: VendorCandidate[];
}

const METHOD_SEPARATOR = "\u001f";

export function methodValue(method: ContactMethod, info: string): string {
  return `${method}${METHOD_SEPARATOR}${method === "Email" ? "" : info}`;
}

export function parseMethodValue(value: string): { method: ContactMethod; info: string } {
  const [method, info = ""] = value.split(METHOD_SEPARATOR);
  return { method: method as ContactMethod, info };
}

function methodLabel(value: string): string {
  const { method, info } = parseMethodValue(value);
  return method === "Email" || !info ? method : `${method}（${info}）`;
}

type ValueSource = VendorCandidate | ImportExistingVendor;
const isExisting = (item: ValueSource): item is ImportExistingVendor => "stopContact" in item && !("raw" in item);

export function fieldValue(item: ValueSource, field: MergeField): string | null {
  const text = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);
  if (isExisting(item)) {
    switch (field) {
      case "廠商名稱": return text(item.name);
      case "Email": return text(item.email);
      case "電話": return text(item.phone);
      case "主要聯絡方式": return item.contactMethod ? methodValue(item.contactMethod, item.contactInfo) : null;
      case "聯絡窗口": return text(item.contactPerson);
      case "窗口職稱": return text(item.title);
      case "產業類別": return text(item.industry);
    }
  }
  switch (field) {
    case "廠商名稱": return text(item.vendorName);
    case "Email": return text(item.email);
    case "電話": return text(item.phone);
    case "主要聯絡方式": return item.contactMethod ? methodValue(item.contactMethod, item.contactInfo) : null;
    case "聯絡窗口": return text(item.contactPerson);
    case "窗口職稱": return text(item.title);
    case "產業類別": return text(item.industry);
  }
}

function labelOf(field: MergeField, value: string): string {
  return field === "主要聯絡方式" ? methodLabel(value) : value;
}

/** 有值的欄位越多越完整 */
export function completeness(row: VendorCandidate): number {
  return [
    row.vendorName, row.email, row.phone, row.otherChannels, row.contactPerson, row.title,
    row.industry, row.contactMethod, row.notes, row.legacy.event, row.legacy.status, row.legacy.date,
  ].filter((value) => value !== null && value !== "").length;
}

/**
 * 預設值的順序：廠商名單既有廠商現有的值 → 日期最新的那列 → 資料最完整的那列。
 * 回傳依這個順序排好的成員。
 */
export function defaultOrder(rows: VendorCandidate[], existing: ImportExistingVendor[]): ValueSource[] {
  const dated = rows.filter((row) => row.legacy.date).sort((a, b) =>
    a.legacy.date === b.legacy.date ? completeness(b) - completeness(a) : a.legacy.date! < b.legacy.date! ? 1 : -1);
  const undated = rows.filter((row) => !row.legacy.date).sort((a, b) =>
    completeness(b) - completeness(a) || a.rowNumber - b.rowNumber);
  return [...(existing.length === 1 ? existing : []), ...dated, ...undated];
}

function sourceLabel(item: ValueSource): string {
  return isExisting(item) ? `廠商名單（${item.id}）` : `${item.source} 第 ${item.rowNumber} 列`;
}

function groupConflicts(rows: VendorCandidate[], existing: ImportExistingVendor[], zone: DuplicateZone): FieldConflict[] {
  const members: ValueSource[] = [...existing, ...rows];
  const order = defaultOrder(rows, existing);
  const conflicts: FieldConflict[] = [];
  for (const field of MERGE_FIELDS) {
    const options = new Map<string, FieldOption>();
    for (const member of members) {
      const value = fieldValue(member, field);
      if (!value) continue;
      const option = options.get(value) ?? { value, label: labelOf(field, value), from: [] };
      option.from.push(sourceLabel(member));
      options.set(value, option);
    }
    if (options.size < 2) continue;
    // 名稱只差空白、大小寫、全半形的不算不一致
    if (field === "廠商名稱" && new Set([...options.keys()].map(vendorNameKey)).size < 2) continue;
    let defaultValue: string | null = null;
    if (zone === "B") {
      for (const member of order) {
        const value = fieldValue(member, field);
        if (value) {
          defaultValue = value;
          break;
        }
      }
    }
    conflicts.push({ field, options: [...options.values()], defaultValue });
  }
  return conflicts;
}

/** 分組的理由：name＝名稱相同或互相包含；email＝Email 相同但名稱不同（各自成一組，不跟名稱相似的組串在一起） */
export type GroupReason = "name" | "email";

function evidenceOf(rows: VendorCandidate[], existing: ImportExistingVendor[], reason: GroupReason): string[] {
  const names = [...new Set([...existing.map((v) => v.name), ...rows.map((r) => r.vendorName ?? "")].map((n) => n.trim()).filter(Boolean))];
  const keys = new Set(names.map(vendorNameKey));
  const emails = [...new Set([...existing.map((v) => v.email), ...rows.map((r) => r.email)].filter((e): e is string => Boolean(e)))];
  if (reason === "email") {
    const evidence = [`Email 相同、名稱不同（${emails[0] ?? ""}；${names.join("／")}）`];
    for (const vendor of existing) evidence.push(`廠商名單已有「${vendor.name}」（${vendor.id}）`);
    evidence.push("可能是同一家用了不同名稱，也可能是原始資料填錯（例如同一列並排了兩張表，名稱和 Email 來自不同廠商）");
    return evidence;
  }
  const evidence = [keys.size === 1 ? `名稱相同（${names[0]}）` : `名稱相似（${names.join("／")}）`];
  const emailCount = [...existing, ...rows].filter((m) => m.email).length;
  if (emails.length === 1 && emailCount > 1) evidence.push(`Email 相同（${emails[0]}）`);
  else if (emails.length > 1) evidence.push(`Email 不同（${emails.join("／")}）`);
  for (const vendor of existing) evidence.push(`廠商名單已有「${vendor.name}」（${vendor.id}）`);
  if (keys.size > 1) evidence.push("名稱不完全相同，可能是同一家，也可能是不同分店或不同廠商");
  return evidence;
}

const emailKey = (email: string | null | undefined) => (email ? email.trim().toLowerCase() : "");
const namesLinked = (a: string, b: string) => looksLikeSameVendor({ vendorName: a, email: null }, { vendorName: b, email: null });

function unionFind(size: number) {
  const parent = Array.from({ length: size }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    parent[find(b)] = find(a);
  };
  return { find, union };
}

/**
 * 分類：直接寫入／疑似重複／缺廠商名稱。
 * 疑似重複的比對包括匯入資料彼此之間，以及跟廠商名單既有廠商；既有廠商彼此不比（不會被匯入合併在一起）。
 *
 * 分組不能「串」（12/16 回報：YCCT、tonymoly、Butybox 被併成一組 5 列）：以前同名、同 Email 都直接 union，
 * 一列「名稱是 A、Email 是 B 的」就會把 A 組和 B 組接起來，再接下一家。現在分兩種組：
 *   1. Email 相同、名稱卻對不上的列（同一個 Email 底下有兩種以上的名稱）→ 這幾列自己一組（理由：Email 相同、名稱不同），
 *      不再參加名稱比對，所以不會把兩邊的名稱組串起來
 *   2. 其他列只用名稱比對（同名或名稱互相包含）分組；同名不同 Email 仍在同一組（B／C 區）
 */
export function classifyRows(rows: VendorCandidate[], existing: ImportExistingVendor[]): Classification {
  const noName = rows.filter((row) => !row.vendorName);
  const named = rows.filter((row) => row.vendorName);
  // 節點：0..named-1 是匯入的列，之後是既有廠商
  const total = named.length + existing.length;
  const isRow = (i: number) => i < named.length;
  const nameOf = (i: number) => (isRow(i) ? named[i].vendorName! : existing[i - named.length].name);
  const emailOf = (i: number) => emailKey(isRow(i) ? named[i].email : existing[i - named.length].email);
  /** 既有廠商彼此不比 */
  const comparable = (i: number, j: number) => isRow(i) || isRow(j);

  // 1. 同一個 Email 底下名稱對不上的：這些節點另外成一組
  const byEmail = new Map<string, number[]>();
  for (let i = 0; i < total; i++) {
    const key = emailOf(i);
    if (key) byEmail.set(key, [...(byEmail.get(key) ?? []), i]);
  }
  const emailGroupOf = new Map<number, string>();
  for (const [key, nodes] of byEmail) {
    if (nodes.length < 2 || !nodes.some(isRow)) continue;
    const local = unionFind(nodes.length);
    for (let a = 0; a < nodes.length; a++) {
      for (let b = a + 1; b < nodes.length; b++) {
        if (comparable(nodes[a], nodes[b]) && namesLinked(nameOf(nodes[a]), nameOf(nodes[b]))) local.union(a, b);
      }
    }
    const nameClusters = new Set(nodes.map((_, a) => local.find(a)));
    if (nameClusters.size > 1) nodes.forEach((node) => emailGroupOf.set(node, key));
  }

  // 2. 分組：Email 組照 Email 接；其他節點只用名稱接
  const uf = unionFind(total);
  const firstOfEmail = new Map<string, number>();
  for (const [node, key] of emailGroupOf) {
    const first = firstOfEmail.get(key);
    if (first === undefined) firstOfEmail.set(key, node);
    else uf.union(first, node);
  }
  for (let i = 0; i < named.length; i++) {
    if (emailGroupOf.has(i)) continue;
    for (let j = i + 1; j < total; j++) {
      if (emailGroupOf.has(j)) continue;
      if (namesLinked(nameOf(i), nameOf(j))) uf.union(i, j);
    }
  }

  const members = new Map<number, number[]>();
  for (let i = 0; i < total; i++) members.set(uf.find(i), [...(members.get(uf.find(i)) ?? []), i]);

  const direct: VendorCandidate[] = [];
  const groups: DuplicateGroup[] = [];
  const grouped = new Set<number>();
  // 依第一列出現的順序編號
  const ordered = [...members.values()]
    .filter((list) => list.length > 1 && list.some(isRow))
    .sort((a, b) => Math.min(...a) - Math.min(...b));
  for (const list of ordered) {
    const groupRows = list.filter(isRow).map((i) => named[i]);
    const groupExisting = list.filter((i) => !isRow(i)).map((i) => existing[i - named.length]);
    list.forEach((i) => grouped.add(i));
    const reason: GroupReason = emailGroupOf.has(list[0]) ? "email" : "name";
    const keys = new Set([...groupRows.map((r) => vendorNameKey(r.vendorName!)), ...groupExisting.map((v) => vendorNameKey(v.name))]);
    const sameName = keys.size === 1 && groupExisting.length <= 1;
    const conflicts = groupConflicts(groupRows, groupExisting, sameName ? "B" : "C");
    const zone: DuplicateZone = !sameName ? "C" : conflicts.length === 0 ? "A" : "B";
    groups.push({
      code: `DUP-${String(groups.length + 1).padStart(2, "0")}`,
      signature: groupSignature(groupRows.map((r) => r.id), groupExisting.map((v) => v.id)),
      zone,
      rowIds: groupRows.map((r) => r.id),
      existing: groupExisting,
      evidence: evidenceOf(groupRows, groupExisting, reason),
      conflicts,
    });
  }
  named.forEach((row, i) => {
    if (!grouped.has(i)) direct.push(row);
  });
  return { direct, groups, noName };
}

export function groupSignature(rowIds: string[], existingIds: string[]): string {
  return [...[...rowIds].sort(), "|", ...[...existingIds].sort()].join(",");
}
