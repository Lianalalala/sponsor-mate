// 內部純核心；產品只由 catalog.ts 的 server-only 入口取得資料。
import type { CurrentUser } from "../current-member.ts";
import { VENDOR_COLUMNS, EVENT_COLUMNS, RECORD_COLUMNS, SHEET_NAMES } from "../sheets/schema.ts";
import { SheetsConnectionError, type SheetsConnectionResult, type SheetsConnectionStatus } from "../sheets/connection-core.ts";
import type { SheetCell } from "../sheets/transport.ts";

export const CATALOG_KINDS = ["vendors", "activities", "records"] as const;
export type CatalogKind = typeof CATALOG_KINDS[number];
export const CATALOG_LABELS: Record<CatalogKind, string> = { vendors: "廠商", activities: "活動", records: "往來紀錄" };
const definitions = {
  vendors: { title: SHEET_NAMES.vendors, columns: VENDOR_COLUMNS },
  activities: { title: SHEET_NAMES.events, columns: EVENT_COLUMNS },
  records: { title: SHEET_NAMES.records, columns: RECORD_COLUMNS },
};
export interface CatalogRow {
  readonly id: string;
  /** 正式 Google Sheet 的 1-based 列號，空列不壓縮。不是可直接用來寫入的權限。 */
  readonly sheetRow: number;
  readonly values: Readonly<Record<string, string>>;
}
export interface CatalogTable { readonly columns: readonly string[]; readonly rows: readonly CatalogRow[] }
export type WorkspaceCatalog = Readonly<Record<CatalogKind, CatalogTable>>;
export type CatalogFailure = Exclude<SheetsConnectionStatus, "ready"> | "data_invalid";
export type CatalogResult = { readonly status: "ready"; readonly user: CurrentUser; readonly catalog: WorkspaceCatalog } |
  { readonly status: CatalogFailure };
export interface WorkspaceCatalogDeps {
  getCurrentUser(headers: Headers): Promise<CurrentUser | null>;
  getConnection(headers: Headers): Promise<SheetsConnectionResult>;
}

function parseTable(table: SheetCell[][], kind: CatalogKind): CatalogTable | null {
  const columns = definitions[kind].columns;
  const isCell = (v: unknown) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
  if (!Array.isArray(table) || table.length < 2 || !Array.isArray(table[0]) || table[0].length !== columns.length ||
    columns.some((c, i) => table[0][i] !== c)) return null;
  if (!Array.isArray(table[1]) || table[1].length > columns.length || !table[1].every(isCell)) return null;
  const ids = new Set<string>();
  const rows: CatalogRow[] = [];
  for (let offset = 2; offset < table.length; offset++) {
    const cells = table[offset];
    if (!Array.isArray(cells) || cells.length > columns.length || !cells.every(isCell)) return null;
    if (cells.every(v => v === "")) continue;
    const id = cells[0];
    if (typeof id !== "string" || !id.trim() || id !== id.trim() || ids.has(id)) return null;
    ids.add(id);
    rows.push(Object.freeze({ id, sheetRow: offset + 1,
      values: Object.freeze(Object.fromEntries(columns.map((c, i) => [c, String(cells[i] ?? "")]))),
    }));
  }
  return Object.freeze({ columns, rows: Object.freeze(rows) });
}

export async function loadWorkspaceCatalog(headers: Headers, deps: WorkspaceCatalogDeps): Promise<CatalogResult> {
  try {
    const requestHeaders = new Headers(headers);
    const user = await deps.getCurrentUser(requestHeaders);
    if (!user) return { status: "not_signed_in" };
    if (!user.clubId) return { status: "no_club" };
    if (user.role !== "pr_lead" && user.role !== "member") return { status: "forbidden" };
    // D-007：兩種已授權角色均經網頁查閱①②③；不開放原始 Sheet 連結、④或⑤。
    const connection = await deps.getConnection(requestHeaders);
    if (connection.status !== "ready") return { status: connection.status };
    if (connection.clubId !== user.clubId) return { status: "forbidden" };
    const tables = await Promise.all(CATALOG_KINDS.map(k => connection.client.readValues(`'${definitions[k].title}'`)));
    const parsed = CATALOG_KINDS.map((k, i) => parseTable(tables[i], k));
    if (parsed.some(t => t === null)) return { status: "data_invalid" };
    const catalog = Object.freeze(Object.fromEntries(CATALOG_KINDS.map((k, i) => [k, parsed[i]!])) as Record<CatalogKind, CatalogTable>);
    const vendors = new Set(catalog.vendors.rows.map(r => r.id));
    const activities = new Set(catalog.activities.rows.map(r => r.id));
    const pairs = new Set<string>();
    for (const row of catalog.records.rows) {
      const vendor = row.values["廠商ID"], activity = row.values["活動ID"];
      const pair = JSON.stringify([vendor, activity]);
      if (!vendors.has(vendor) || !activities.has(activity) || pairs.has(pair)) return { status: "data_invalid" };
      pairs.add(pair);
    }
    // 不快取跨 request 的資料；讀取期間撤權、換社團或換人時丟棄快照。
    const current = await deps.getCurrentUser(requestHeaders);
    if (!current || current.id !== user.id || current.role !== user.role || current.clubId !== user.clubId || current.email !== user.email) return { status: "forbidden" };
    return { status: "ready", user: current, catalog };
  } catch (error) {
    return { status: error instanceof SheetsConnectionError ? error.status : "unavailable" };
  }
}

/** 關聯名稱以已驗證的 ID 查①②，不依賴③可能過時／未計算的名稱公式。 */
export function catalogDisplayValue(catalog: WorkspaceCatalog, kind: CatalogKind, row: CatalogRow, column: string): string {
  if (kind === "records" && column === "廠商名稱") return catalog.vendors.rows.find(v => v.id === row.values["廠商ID"])?.values["廠商名稱"] || row.values["廠商ID"];
  if (kind === "records" && column === "活動名稱") return catalog.activities.rows.find(v => v.id === row.values["活動ID"])?.values["活動名稱"] || row.values["活動ID"];
  return row.values[column] ?? "";
}

export function contactStopLabel(row: CatalogRow): string {
  const value = row.values["廠商主動要求停止聯絡"]?.trim().toLowerCase();
  return value === "是" || value === "true" ? "停止聯絡" : value === "否" || value === "false" ? "未標記停止" : "停止聯絡狀態待確認";
}

/** 查詢只改變已授權資料的顯示，不接受社團、試算表、Token 或 Range。 */
export function selectCatalogRows(catalog: WorkspaceCatalog, kind: CatalogKind, input: { query: string; activity: string; page: number }) {
  const query = input.query.trim().slice(0, 120).toLocaleLowerCase("zh-TW");
  const related = input.activity && catalog.activities.rows.some(r => r.id === input.activity)
    ? new Set(catalog.records.rows.filter(r => r.values["活動ID"] === input.activity).map(r => r.values["廠商ID"])) : null;
  const rows = catalog[kind].rows.filter(r => (!query || [...Object.values(r.values),
    ...(kind === "records" ? [catalogDisplayValue(catalog, kind, r, "廠商名稱"), catalogDisplayValue(catalog, kind, r, "活動名稱")] : []),
  ].some(v => v.toLocaleLowerCase("zh-TW").includes(query))) &&
    (!input.activity || (kind === "activities" ? r.id === input.activity : kind === "records" ? r.values["活動ID"] === input.activity : related?.has(r.id))));
  const pageCount = Math.max(1, Math.ceil(rows.length / 25));
  const page = Number.isSafeInteger(input.page) && input.page >= 1 ? Math.min(input.page, pageCount) : 1;
  return { rows: rows.slice((page - 1) * 25, page * 25), total: rows.length, page, pageCount };
}
