// 從一句話裡算出任務日期，例如「下週三提醒我跟指導老師回報進度」。
// 日期是可計算的規則，一律由程式算，不交給 AI（AGENTS.md）。
// 一週從週一開始：「下週三」是下一個週一開始那一週的週三。

const WEEKDAY: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const WEEK_WORD = "(?:週|周|星期|禮拜)";

function toDay(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function fromDay(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** 星期幾（0 = 週日） */
export function weekdayOf(date: string): number {
  return new Date(toDay(date) * 86_400_000).getUTCDay();
}

const WEEKDAY_NAME = ["日", "一", "二", "三", "四", "五", "六"];

/** 「2026-12-09」→「12/9（三）」 */
export function formatTaskDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}（${WEEKDAY_NAME[weekdayOf(date)]}）`;
}

export function addDays(date: string, n: number): string {
  return fromDay(toDay(date) + n);
}

/** 這一週（週一開始）的週一 */
function mondayOf(date: string): number {
  return toDay(date) - ((weekdayOf(date) + 6) % 7);
}

export interface ParsedDate {
  /** YYYY-MM-DD */
  date: string;
  /** 句子裡對到的日期文字（含「前」「之前」），用來從標題移除 */
  phrase: string;
}

type Rule = [RegExp, (m: RegExpMatchArray, today: string) => string | null];

const RULES: Rule[] = [
  [/今天/, (_, t) => t],
  [/大後天/, (_, t) => addDays(t, 3)],
  [/後天/, (_, t) => addDays(t, 2)],
  [/明天|明日/, (_, t) => addDays(t, 1)],
  [/(\d{1,3})\s*天後/, (m, t) => addDays(t, Number(m[1]))],
  // 下週三：下一週的週三
  [new RegExp(`下${WEEK_WORD}([一二三四五六日天])`), (m, t) => fromDay(mondayOf(t) + 7 + ((WEEKDAY[m[1]] + 6) % 7))],
  // 週五、這週五、本週五：從今天起最近的那一天（今天是週五就是今天）
  [new RegExp(`(?:這|本)?${WEEK_WORD}([一二三四五六日天])`), (m, t) => addDays(t, (WEEKDAY[m[1]] - weekdayOf(t) + 7) % 7)],
  // 12/9、12月9日、12月9號：已經過了就算明年
  [/(\d{1,2})\s*[/月]\s*(\d{1,2})\s*[日號]?/, (m, t) => {
    const month = Number(m[1]);
    const day = Number(m[2]);
    let year = Number(t.slice(0, 4));
    const make = (y: number) => `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    // 不存在的日期（例如 2/30）不算
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    if (toDay(make(year)) < toDay(t)) year += 1;
    return make(year);
  }],
];

/** 找出句子裡的日期；找不到回傳 null（讓使用者在卡片上自己選日期） */
export function parseTaskDate(text: string, today: string): ParsedDate | null {
  for (const [pattern, toDate] of RULES) {
    const m = text.match(pattern);
    if (!m) continue;
    const date = toDate(m, today);
    if (!date) continue;
    // 連同後面的「前」「之前」一起當成日期文字
    const after = text.slice((m.index ?? 0) + m[0].length);
    const suffix = after.match(/^\s*(之前|以前|前)/)?.[0] ?? "";
    return { date, phrase: m[0] + suffix };
  }
  return null;
}

export interface TaskDraft {
  title: string;
  /** 找不到日期時是 null */
  date: string | null;
}

/** 「下週三提醒我跟指導老師回報進度」→ { title: "跟指導老師回報進度", date: "2026-12-09" } */
export function extractTask(text: string, today: string): TaskDraft {
  const parsed = parseTaskDate(text, today);
  let title = parsed ? text.replace(parsed.phrase, " ") : text;
  title = title
    .replace(/＋\s*新增任務|新增任務|新增一個任務|建立任務/g, " ")
    .replace(/提醒我|幫我|請你|請|記得|要記得/g, " ")
    .replace(/^[\s，,：:。、]*(在|要|去)?/, "")
    .replace(/[\s，,：:。、]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return { title, date: parsed?.date ?? null };
}
