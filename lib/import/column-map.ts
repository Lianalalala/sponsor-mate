// 匯入舊資料第 2 步「欄位對應確認」的規則（D-041）。純函式，瀏覽器和伺服器都可以用。
//
// - 以「欄」為單位：舊表的每一欄對應到廠商名單的一個欄位，或寫進備註，或只留在舊資料封存區
// - A 區（必須確認）：廠商名稱、聯絡方式相關欄、看起來像聯絡資料的欄、AI 沒把握或程式驗證不過的欄
// - B 區（AI 有把握）：AI 說有把握，而且程式驗證值的格式也對得上
// 「有把握」不能只看 AI：一定要通過 verifyColumn。

import { cleanDate } from "../washing/date.ts";
import { cleanEmail } from "../washing/email.ts";

/** 每一欄可以選的去處 */
export const COLUMN_TARGETS = [
  "廠商名稱",
  "Email",
  "電話",
  "其他聯絡管道",
  "混合聯絡",
  "聯絡窗口",
  "窗口職稱",
  "產業類別",
  "備註",
  "舊活動",
  "舊狀態",
  "舊日期",
  "封存",
] as const;
export type ColumnTarget = (typeof COLUMN_TARGETS)[number];

/** 下拉選單上的文字（畫面不出現資料表編號，D-042） */
export const TARGET_LABELS: Record<ColumnTarget, string> = {
  廠商名稱: "廠商名稱",
  Email: "Email",
  電話: "電話",
  其他聯絡管道: "其他聯絡管道（LINE、IG、官網…）",
  混合聯絡: "混合，交給 AI 拆",
  聯絡窗口: "聯絡窗口",
  窗口職稱: "窗口職稱",
  產業類別: "產業類別",
  備註: "備註",
  舊活動: "活動（寫進備註）",
  舊狀態: "狀態（寫進備註）",
  舊日期: "日期（寫進備註）",
  封存: "只留在舊資料封存區",
};

/** 聯絡方式相關的去處：一律放 A 區 */
export const CONTACT_TARGETS: readonly ColumnTarget[] = ["Email", "電話", "其他聯絡管道", "混合聯絡"];

const norm = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

// 台灣常見電話寫法：09xx-xxx-xxx、02-1234-5678、(02)1234-5678、+886 9xx…
export const PHONE = /(?:\+?886[-\s]?9\d{2}|09\d{2})[-\s]?\d{3}[-\s]?\d{3}|(?:\+?886[-\s]?|\(?0\d{1,2}\)?[-\s]?)\d{3,4}[-\s]?\d{4}/u;
const URL_LIKE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|tw|io|co)\b|line\.me|instagram\.com|facebook\.com|@[a-z0-9_.]{3,}/iu;

const isEmail = (value: string) => cleanEmail(value).candidates.length > 0;
const isPhone = (value: string) => PHONE.test(value.normalize("NFKC"));
const isUrlOrId = (value: string) => URL_LIKE.test(value.normalize("NFKC"));

/** 一個值看起來像不像聯絡資料（Email、電話、網址或帳號） */
export function looksLikeContactValue(value: string): boolean {
  return isEmail(value) || isPhone(value) || isUrlOrId(value);
}

const nonEmpty = (values: string[]) => values.map((v) => v.trim()).filter((v) => v !== "");
const share = (values: string[], test: (v: string) => boolean) =>
  values.length === 0 ? 0 : values.filter(test).length / values.length;

/** 值像 Email／電話／網址的欄（三成以上），一律放 A 區、不能只留在封存區 */
export const CONTACT_LIKE_SHARE = 0.3;
/** 程式驗證格式：八成以上符合才算對得上 */
export const VERIFY_SHARE = 0.8;

export function looksLikeContactColumn(values: string[]): boolean {
  return share(nonEmpty(values), looksLikeContactValue) >= CONTACT_LIKE_SHARE;
}

/**
 * 程式驗證「這一欄真的是這種資料」。對不上就不能放 B 區。
 * 沒有格式可驗的欄位（窗口、職稱、產業、備註、活動、狀態）只要求不像聯絡資料。
 */
export function verifyColumn(target: ColumnTarget, values: string[]): boolean {
  const cells = nonEmpty(values);
  switch (target) {
    case "Email":
      return share(cells, isEmail) >= VERIFY_SHARE;
    case "電話":
      return share(cells, isPhone) >= VERIFY_SHARE;
    case "舊日期":
      return share(cells, (v) => cleanDate(v).check === "valid" || cleanDate(v).check === "missing_year") >= VERIFY_SHARE;
    case "廠商名稱":
    case "其他聯絡管道":
    case "混合聯絡":
      return false; // 這些一律要人確認
    default:
      return !looksLikeContactColumn(cells);
  }
}

export interface ColumnSuggestion {
  column: number;
  target: ColumnTarget | null;
  /** AI 自己說有沒有把握 */
  confident: boolean;
}

/** A 必須確認／B AI 有把握／hidden 不顯示（AI 有把握是活動、狀態、日期或只留在封存區的欄） */
export type Zone = "A" | "B" | "hidden";

/** 不寫進廠商名單欄位的去處 */
export const NOTE_OR_ARCHIVE: readonly ColumnTarget[] = ["舊活動", "舊狀態", "舊日期", "封存"];

export interface ColumnProposal {
  column: number;
  header: string;
  /** 前 3 個不重複的非空值 */
  samples: string[];
  target: ColumnTarget;
  zone: Zone;
  /** true：下拉選單不能選「只留在封存區」 */
  contactLike: boolean;
}

function samplesOf(rows: string[][], column: number, count = 3): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const value = (row[column] ?? "").trim();
    if (value && !out.includes(value)) out.push(value);
    if (out.length === count) break;
  }
  return out;
}

const HINTS: [ColumnTarget, string[]][] = [
  ["廠商名稱", ["廠商名稱", "廠商", "公司", "店家", "品牌", "企業", "名稱", "vendor", "company", "brand"]],
  ["混合聯絡", ["聯絡方式", "聯絡資訊", "聯絡資料", "聯繫方式", "contact"]],
  ["Email", ["email", "e-mail", "信箱", "電子郵件", "mail"]],
  ["電話", ["電話", "手機", "phone", "tel", "mobile"]],
  ["其他聯絡管道", ["line", "ig", "instagram", "facebook", "fb", "官網", "網站", "website", "表單"]],
  ["聯絡窗口", ["窗口", "聯絡人", "負責窗口"]],
  ["窗口職稱", ["職稱", "職位", "title"]],
  ["產業類別", ["產業", "類別", "行業", "industry", "category"]],
  ["舊活動", ["活動", "event"]],
  ["舊狀態", ["狀態", "狀況", "進度", "status"]],
  ["舊日期", ["日期", "時間", "date"]],
  ["備註", ["備註", "註記", "note", "remark", "memo"]],
];

/** AI 沒回應時的退路：只看欄位名稱猜，結果全部放 A 區 */
export function guessTargets(headers: string[]): (ColumnTarget | null)[] {
  const out: (ColumnTarget | null)[] = headers.map(() => null);
  let nameTaken = false;
  headers.forEach((header, column) => {
    const key = norm(header);
    for (const [target, words] of HINTS) {
      if (target === "廠商名稱" && nameTaken) continue;
      if (words.some((word) => key.includes(norm(word)))) {
        out[column] = target;
        if (target === "廠商名稱") nameTaken = true;
        break;
      }
    }
  });
  return out;
}

/**
 * 把 AI 的建議（可能是 null＝AI 沒回應）整理成畫面要的每欄提案。
 * 廠商名稱只能剛好一欄：AI 給了好幾欄時只留第一欄，其他改成「只留在封存區」並放 A 區。
 */
export function proposeColumns(
  headers: string[],
  rows: string[][],
  suggestions: ColumnSuggestion[] | null,
): ColumnProposal[] {
  const fromAi = new Map<number, ColumnSuggestion>();
  for (const s of suggestions ?? []) {
    if (Number.isInteger(s.column) && s.column >= 0 && s.column < headers.length && !fromAi.has(s.column)) {
      fromAi.set(s.column, s);
    }
  }
  const guessed = suggestions === null ? guessTargets(headers) : null;
  let nameUsed = false;

  return headers.map((header, column) => {
    const values = rows.map((row) => row[column] ?? "");
    const contactLike = looksLikeContactColumn(values);
    const ai = fromAi.get(column);
    let target: ColumnTarget | null = guessed ? guessed[column] : (ai?.target ?? null);
    let confident = guessed ? false : (ai?.confident ?? false);
    if (target === "廠商名稱") {
      if (nameUsed) {
        target = null;
        confident = false;
      } else nameUsed = true;
    }
    // AI 沒對應到的欄：像聯絡資料的預設交給 AI 拆，其他只留在封存區；像聯絡資料的欄不能只留在封存區
    if (contactLike && (target === null || target === "封存")) {
      target = "混合聯絡";
      confident = false;
    } else if (target === null) {
      target = "封存"; // AI 說用不到的欄；AI 有把握就不顯示
    }
    const inA =
      !confident ||
      target === "廠商名稱" ||
      CONTACT_TARGETS.includes(target) ||
      contactLike ||
      !verifyColumn(target, values);
    const zone: Zone = inA ? "A" : NOTE_OR_ARCHIVE.includes(target) ? "hidden" : "B";
    return { column, header, samples: samplesOf(rows, column), target, zone, contactLike };
  });
}

/** 公關長可以選的去處；像聯絡資料的欄不能只留在封存區 */
export function allowedTargets(proposal: Pick<ColumnProposal, "contactLike">): ColumnTarget[] {
  return COLUMN_TARGETS.filter((target) => !(proposal.contactLike && target === "封存"));
}

export interface MapCheck {
  /** 有錯就不能按「確認並開始整理」 */
  errors: string[];
  /** 警告：仍可繼續 */
  warnings: string[];
}

/** 檢查一個檔案（分頁）的欄位對應 */
export function checkColumnMap(
  targets: readonly (ColumnTarget | null)[],
  contactLike: readonly boolean[] = [],
): MapCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const nameColumns = targets.filter((t) => t === "廠商名稱").length;
  if (nameColumns === 0) errors.push("請選一欄當「廠商名稱」");
  if (nameColumns > 1) errors.push("「廠商名稱」只能對應一欄");
  if (targets.some((t) => t === null || !(COLUMN_TARGETS as readonly string[]).includes(t))) {
    errors.push("有欄位還沒選去處");
  }
  if (targets.some((t, i) => t === "封存" && contactLike[i])) {
    errors.push("看起來是聯絡資料的欄不能只留在舊資料封存區");
  }
  if (!targets.some((t) => t !== null && CONTACT_TARGETS.includes(t))) {
    warnings.push("沒有任何聯絡方式欄，匯入的廠商都會沒有聯絡方式，之後要到廠商名單補");
  }
  return { errors, warnings };
}

/** 一個來源（檔案＋分頁）確認後的對應，用欄位名稱記；也存進 import_batch，之後重新整理用 */
export interface SourceMap {
  /** 例如「歷屆廠商.xlsx｜工作表1」 */
  source: string;
  /** 原始資料的欄位名稱（重複的名稱會加「 (2)」區分，見 rawKeys） */
  keys: string[];
  targets: ColumnTarget[];
}

/** 欄位名稱當成⑤「原始資料」的 key；名稱重複時加編號，避免互相蓋掉 */
export function rawKeys(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, index) => {
    const base = header.trim() || `第 ${index + 1} 欄`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

export function isValidSourceMap(value: unknown): value is SourceMap {
  if (typeof value !== "object" || value === null) return false;
  const { source, keys, targets } = value as Record<string, unknown>;
  return (
    typeof source === "string" && source.trim() !== "" && source.length <= 200 &&
    Array.isArray(keys) && keys.length > 0 && keys.length <= 100 && keys.every((k) => typeof k === "string") &&
    new Set(keys).size === keys.length &&
    Array.isArray(targets) && targets.length === keys.length &&
    targets.every((t) => (COLUMN_TARGETS as readonly unknown[]).includes(t)) &&
    checkColumnMap(targets as ColumnTarget[]).errors.length === 0
  );
}
