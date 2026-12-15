// 廠商名單「備註」「聯絡備註」的寫法（D-041）。純函式。
//
// 舊活動、舊狀態、舊日期不寫進活動紀錄、往來紀錄，只在備註留一行：
//   【舊資料】活動｜狀態｜日期
// 合併的組每列各一行，依日期由舊到新排；只往後加、不覆寫原本的內容。

export interface LegacyFacts {
  event: string;
  status: string;
  /** ISO 日期；看不懂的日期是 null，改寫原文 */
  date: string | null;
  dateRaw: string;
}

const clean = (text: string) => text.replace(/[\r\n|｜]+/gu, " ").trim();

/** 一列舊資料的備註；活動、狀態、日期都空就是 null（不寫） */
export function legacyLine(facts: LegacyFacts): string | null {
  const event = clean(facts.event);
  const status = clean(facts.status);
  const date = facts.date ?? clean(facts.dateRaw);
  if (!event && !status && !date) return null;
  return `【舊資料】${event}｜${status}｜${date}`;
}

/**
 * 舊表「備註」欄（可以好幾欄）寫進廠商備註的一行（M3）：
 *   【舊資料】備註：去年有贊助飲料；贊助內容：折價券
 * 每欄「欄名：內容」，空的欄不寫；全部空就是 null。
 */
export function legacyNoteLine(cells: readonly { label: string; value: string }[]): string | null {
  const parts = cells
    .map(({ label, value }) => ({ label: clean(label), value: clean(value) }))
    .filter((cell) => cell.value !== "")
    .map((cell) => (cell.label ? `${cell.label}：${cell.value}` : cell.value));
  return parts.length === 0 ? null : `【舊資料】${parts.join("；")}`;
}

/** 多列的備註：依日期由舊到新，沒有日期的放最後（保持原本順序），重複的只留一行 */
export function legacyLines(rows: LegacyFacts[]): string[] {
  const indexed = rows.map((row, index) => ({ row, index }));
  indexed.sort((a, b) => {
    const da = a.row.date;
    const db = b.row.date;
    if (da && db && da !== db) return da < db ? -1 : 1;
    if (da && !db) return -1;
    if (!da && db) return 1;
    return a.index - b.index;
  });
  const lines: string[] = [];
  for (const { row } of indexed) {
    const line = legacyLine(row);
    if (line && !lines.includes(line)) lines.push(line);
  }
  return lines;
}

/**
 * 只往後加：原本的內容保留在最前面，新的每一段換一行接在後面；原本已經有的那一行不重複加。
 */
export function appendNotes(current: string, additions: readonly string[]): string {
  const existing = current.replace(/\s+$/u, "");
  const existingLines = new Set(existing.split("\n").map((line) => line.trim()).filter(Boolean));
  const added: string[] = [];
  for (const raw of additions) {
    const text = raw.trim();
    if (!text) continue;
    if (existingLines.has(text) || added.includes(text)) continue;
    added.push(text);
  }
  if (added.length === 0) return existing;
  return existing ? `${existing}\n${added.join("\n")}` : added.join("\n");
}
