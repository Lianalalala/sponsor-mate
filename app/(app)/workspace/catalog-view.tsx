import Link from "next/link";
import { CATALOG_LABELS, catalogDisplayValue, contactStopLabel, selectCatalogRows,
  type CatalogKind, type CatalogRow, type WorkspaceCatalog } from "../../../lib/workspace/catalog-core";

// 註：這個檔案會被 lib/workspace/__tests__ 與 lib/drafts/__tests__ 直接轉譯測試，
// 測試只提供 next/link 與 catalog-core，所以不從 @/components/ui 匯入元件；
// 下面的 class 與 <Table>／<Badge>／<Input>／<Select>／<Button> 用同一組設計 token。

const listColumns: Record<CatalogKind, readonly string[]> = {
  vendors: ["廠商名稱", "聯絡窗口", "主要聯絡方式", "主要聯絡資訊", "Email", "電話", "廠商主動要求停止聯絡"],
  activities: ["活動名稱", "活動日期", "活動狀態", "招商截止日", "合作需求", "企劃書版本"],
  records: ["廠商名稱", "活動名稱", "負責組員", "聯絡狀態", "處理決策", "合作承諾"],
};

const control =
  "block w-full rounded-control border border-border-strong bg-canvas text-body text-text placeholder:text-text-faint " +
  "focus:border-rose focus:outline-none focus:ring-2 focus:ring-rose-soft";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose";
const secondaryButton = `inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-control border border-border-strong bg-canvas px-3 text-body font-medium text-text hover:bg-subtle ${focusRing}`;
const primaryButtonSm = `inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-control bg-rose-strong px-2.5 text-table font-medium text-canvas hover:bg-rose-hover ${focusRing}`;
const textLink = `text-text-muted underline-offset-4 hover:text-text hover:underline ${focusRing}`;
const th = "h-9 border-b border-border px-3 text-left text-caption font-medium whitespace-nowrap text-text-muted";
const td = "h-9 max-w-64 border-b border-border px-3 align-middle break-words text-text group-last/row:border-b-0";

/** 「停止聯絡」欄的小標籤（同 <StatusChip status="do_not_contact">；未標記為灰、待確認為橘） */
function ContactStopChip({ row }: { row: CatalogRow }) {
  const label = contactStopLabel(row);
  const tone = label === "停止聯絡" ? "bg-red-bg text-red-fg" : label === "未標記停止" ? "bg-gray-bg text-gray-fg" : "bg-orange-bg text-orange-fg";
  const dot = label === "停止聯絡" ? "bg-red-dot" : label === "未標記停止" ? "bg-gray-dot" : "bg-orange-dot";
  return (
    <span className={`inline-flex h-5 shrink-0 items-center gap-1.5 rounded-[4px] px-1.5 text-caption font-medium whitespace-nowrap ${tone}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

/** 純顯示元件，不取得 Session、Token、網址或環境變數；資料由 server-only DAL 授權後供應。 */
export default function CatalogView({ catalog, kind, query, activity, page, selected }: {
  catalog: WorkspaceCatalog; kind: CatalogKind; query: string; activity: string; page: number; selected?: CatalogRow;
}) {
  const view = selectCatalogRows(catalog, kind, { query, activity, page });
  const link = (nextPage: number, id?: string) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (activity) params.set("activity", activity);
    params.set("page", String(nextPage));
    if (id) params.set("id", id);
    return `/workspace/${kind}?${params}`;
  };
  const value = (row: CatalogRow, column: string) => column === "廠商主動要求停止聯絡"
    ? <ContactStopChip row={row} />
    : catalogDisplayValue(catalog, kind, row, column) || "—";
  const composeLink = (row: CatalogRow) => `/workspace/compose?${new URLSearchParams({ vendor: row.id, ...(activity ? { activity } : {}) })}`;
  const heading = (column: string) => column === "廠商主動要求停止聯絡" ? "停止聯絡" : column;

  return <>
    <p className="text-table text-text-muted">社團資料庫中的正式資料。此頁只供查閱，不會修改資料或寄信。</p>
    <form method="get" className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
      <label className="min-w-0 flex-1 text-table font-medium text-text">搜尋
        <input name="q" defaultValue={query} maxLength={120} placeholder="名稱、聯絡方式或其他資料" className={`mt-1 h-8 px-2.5 font-normal ${control}`} />
      </label>
      <label className="min-w-0 flex-1 text-table font-medium text-text">活動
        <select name="activity" defaultValue={activity} className={`mt-1 h-8 px-2 font-normal ${control}`}>
          <option value="">全部活動</option>
          {catalog.activities.rows.map(r => <option key={r.id} value={r.id}>{r.values["活動名稱"] || r.id}</option>)}
        </select>
      </label>
      <button type="submit" className={secondaryButton}>套用篩選</button>
    </form>
    {selected && <section className="mt-4 rounded-card border border-border bg-canvas" aria-labelledby="record-heading">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 id="record-heading" className="min-w-0 break-all text-body font-semibold text-text">資料詳情 · {selected.id}</h2>
          <p className="mt-0.5 text-caption text-text-muted">資料列 {selected.sheetRow}（含標題與說明列）</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {kind === "vendors" && <Link href={composeLink(selected)} prefetch={false} className={primaryButtonSm}>建立招商信</Link>}
          <Link href={link(view.page)} prefetch={false} className={`text-table ${textLink}`}>關閉詳情</Link>
        </div>
      </div>
      <div className="px-4 py-3">
        {kind === "records" && <nav aria-label="關聯資料" className="mb-3 flex flex-wrap gap-4 text-table">
          <Link href={`/workspace/vendors?${new URLSearchParams({ id: selected.values["廠商ID"] })}`} prefetch={false} className={textLink}>查看關聯廠商</Link>
          <Link href={`/workspace/activities?${new URLSearchParams({ id: selected.values["活動ID"] })}`} prefetch={false} className={textLink}>查看關聯活動</Link>
        </nav>}
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {catalog[kind].columns.map(column => <div key={column} className="min-w-0"><dt className="text-caption text-text-muted">{column}</dt><dd className="mt-0.5 whitespace-pre-wrap break-words text-table text-text">{value(selected, column)}</dd></div>)}
        </dl>
      </div>
    </section>}
    <p className="mt-4 mb-2 text-caption text-text-muted tabular-nums">符合篩選 {view.total} 筆 · 第 {view.page}／{view.pageCount} 頁</p>
    {view.rows.length ? <>
      <div className="hidden overflow-auto rounded-card border border-border bg-canvas md:block" role="region" aria-label={`${CATALOG_LABELS[kind]}清單，可橫向捲動`} tabIndex={0}>
        <table className="w-full min-w-[800px] border-separate border-spacing-0 text-left text-table">
          <caption className="sr-only">{CATALOG_LABELS[kind]}資料，每頁最多 25 筆</caption>
          <thead className="sticky top-0 z-10 bg-surface"><tr>{listColumns[kind].map(c => <th key={c} scope="col" className={th}>{heading(c)}</th>)}<th scope="col" className={th}>操作</th></tr></thead>
          <tbody>{view.rows.map(row => <tr key={row.id} className="group/row hover:bg-surface">
            {listColumns[kind].map(column => <td key={column} className={td}>{value(row, column)}</td>)}
            <td className={`${td} whitespace-nowrap`}>
              <span className="flex items-center gap-3">
                <Link href={link(view.page, row.id)} prefetch={false} className={textLink}>查看詳情<span className="sr-only"> {row.id}</span></Link>
                {kind === "vendors" && <Link href={composeLink(row)} prefetch={false} className={textLink}>建立招商信<span className="sr-only"> {row.id}</span></Link>}
              </span>
            </td>
          </tr>)}</tbody>
        </table>
      </div>
      <ul className="divide-y divide-border rounded-card border border-border bg-canvas md:hidden" aria-label={`${CATALOG_LABELS[kind]}行動版清單`}>
        {view.rows.map(row => <li key={row.id} className="min-w-0 px-4 py-3">
          <dl className="grid gap-2">{listColumns[kind].map(column => <div key={column} className="min-w-0"><dt className="text-caption text-text-muted">{heading(column)}</dt><dd className="mt-0.5 break-words text-table text-text">{value(row, column)}</dd></div>)}</dl>
          <div className="mt-2 flex flex-wrap gap-4 text-table">
            <Link href={link(view.page, row.id)} prefetch={false} className={`inline-flex min-h-8 items-center ${textLink}`}>查看詳情<span className="sr-only"> {row.id}</span></Link>
            {kind === "vendors" && <Link href={composeLink(row)} prefetch={false} className={`inline-flex min-h-8 items-center ${textLink}`}>建立招商信<span className="sr-only"> {row.id}</span></Link>}
          </div>
        </li>)}
      </ul>
    </> : <div className="flex flex-col items-center justify-center rounded-card border border-border bg-canvas px-6 py-12 text-center">
      <p className="text-body font-semibold text-text">{query || activity ? "沒有符合篩選條件的資料。" : "目前尚無資料。"}</p>
      <p className="mt-1 max-w-sm text-table text-text-muted">{query || activity ? "換個關鍵字，或清除篩選看全部資料。" : "匯入或新增資料後會出現在這裡。"}</p>
    </div>}
    <nav aria-label="資料分頁" className="mt-3 flex flex-wrap items-center gap-4 text-table">
      {view.page > 1 && <Link href={link(view.page - 1)} prefetch={false} className={textLink}>上一頁</Link>}
      {view.page < view.pageCount && <Link href={link(view.page + 1)} prefetch={false} className={textLink}>下一頁</Link>}
      <Link href={`/workspace/${kind}`} prefetch={false} className={textLink}>清除篩選</Link>
    </nav>
  </>;
}
