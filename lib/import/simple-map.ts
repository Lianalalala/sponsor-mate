// 欄位對應畫面「以目標欄位為主」（M3）：只顯示三列——廠商名稱、聯絡方式、備註。純函式，瀏覽器和伺服器都可以用。
//
// - 廠商名稱：剛好一欄（必填）
// - 聯絡方式：一或多欄；Email、電話、混合欄位都算。每一欄實際怎麼拆沿用 column-map.ts 的判斷，使用者不用分
// - 備註：零或多欄，內容合併寫進廠商名單的「備註」（【舊資料】格式，見 notes.ts）
// - 其他欄：一律「只留在舊資料封存區」，不寫進廠商名單
// 一欄只能放在一列。最後轉回每欄一個 ColumnTarget，交給既有的 checkColumnMap、SourceMap 和伺服器重算。

import {
  checkColumnMap,
  CONTACT_TARGETS,
  type ColumnProposal,
  type ColumnTarget,
  type MapCheck,
} from "./column-map.ts";

export interface SimpleMap {
  /** 廠商名稱是第幾欄；還沒選是 null */
  name: number | null;
  /** 聯絡方式的欄（依欄位順序） */
  contact: number[];
  /** 備註的欄（依欄位順序） */
  notes: number[];
}

export type SimpleField = "name" | "contact" | "notes";

/** 畫面上的三列 */
export const SIMPLE_FIELDS: { field: SimpleField; label: string; hint: string; required: boolean; multiple: boolean }[] = [
  { field: "name", label: "廠商名稱", hint: "必填，選一欄", required: true, multiple: false },
  { field: "contact", label: "聯絡方式", hint: "Email、電話、混在一起的都可以，可選多欄", required: false, multiple: true },
  { field: "notes", label: "備註", hint: "選填，可選多欄，合併寫進廠商的備註", required: false, multiple: true },
];

/** 算在「聯絡方式」的原本去處（聯絡窗口也算：是聯絡資料的一部分） */
const CONTACT_LIKE_TARGETS: readonly ColumnTarget[] = [...CONTACT_TARGETS, "聯絡窗口"];

const sorted = (columns: number[]) => [...new Set(columns)].sort((a, b) => a - b);

/** 從 AI／程式的每欄提案，先選好三列 */
export function simpleMapFromProposals(proposals: readonly ColumnProposal[]): SimpleMap {
  const name = proposals.find((p) => p.target === "廠商名稱")?.column ?? null;
  const contact = proposals
    .filter((p) => p.column !== name && (CONTACT_LIKE_TARGETS.includes(p.target) || p.contactLike))
    .map((p) => p.column);
  const notes = proposals
    .filter((p) => p.column !== name && !contact.includes(p.column) && p.target === "備註")
    .map((p) => p.column);
  return { name, contact: sorted(contact), notes: sorted(notes) };
}

/** 沒放進三列的欄：只留在舊資料封存區 */
export function archivedColumns(proposals: readonly ColumnProposal[], map: SimpleMap): number[] {
  const used = new Set<number>([...(map.name === null ? [] : [map.name]), ...map.contact, ...map.notes]);
  return proposals.map((p) => p.column).filter((column) => !used.has(column));
}

/**
 * 把某一欄放進某一列（或從某一列拿掉）。一欄只能在一列：放進新的列會從其他列移走。
 * 廠商名稱只有一欄：換欄時舊的那欄回到封存。
 */
export function setColumn(map: SimpleMap, field: SimpleField, column: number, on: boolean): SimpleMap {
  const without = {
    name: map.name === column ? null : map.name,
    contact: map.contact.filter((c) => c !== column),
    notes: map.notes.filter((c) => c !== column),
  };
  if (!on) {
    return field === "name" ? { ...map, name: map.name === column ? null : map.name } : { ...map, [field]: map[field].filter((c) => c !== column) };
  }
  if (field === "name") return { ...without, name: column };
  return { ...without, [field]: sorted([...without[field], column]) };
}

/**
 * 轉回每欄一個去處：
 * - 聯絡方式的欄：AI／程式原本判斷是 Email、電話、其他管道、混合、聯絡窗口就沿用；其他一律「混合，交給 AI 拆」
 * - 備註的欄：備註；其他：封存
 */
export function targetsFromSimpleMap(proposals: readonly ColumnProposal[], map: SimpleMap): ColumnTarget[] {
  return proposals.map((p): ColumnTarget => {
    if (p.column === map.name) return "廠商名稱";
    if (map.contact.includes(p.column)) return CONTACT_LIKE_TARGETS.includes(p.target) ? p.target : "混合聯絡";
    if (map.notes.includes(p.column)) return "備註";
    return "封存";
  });
}

/** 有錯就不能按「確認，開始整理」；沿用 checkColumnMap 的規則，訊息改成三列的說法 */
export function checkSimpleMap(proposals: readonly ColumnProposal[], map: SimpleMap): MapCheck {
  const targets = targetsFromSimpleMap(proposals, map);
  const base = checkColumnMap(targets, proposals.map((p) => p.contactLike));
  const errors = base.errors.map((error) =>
    error === "看起來是聯絡資料的欄不能只留在舊資料封存區"
      ? `「${contactLikeArchived(proposals, map).join("」「")}」看起來是聯絡資料，請放進「聯絡方式」`
      : error,
  );
  return { errors, warnings: base.warnings };
}

function contactLikeArchived(proposals: readonly ColumnProposal[], map: SimpleMap): string[] {
  const archived = new Set(archivedColumns(proposals, map));
  return proposals.filter((p) => p.contactLike && archived.has(p.column)).map((p) => p.header || `第 ${p.column + 1} 欄`);
}

/** 「已自動選好」：這一列有程式先選好的欄，而且使用者還沒改過 */
export function autoPicked(initial: SimpleMap, current: SimpleMap, field: SimpleField): boolean {
  if (field === "name") return initial.name !== null && initial.name === current.name;
  return initial[field].length > 0 && initial[field].join(",") === current[field].join(",");
}
