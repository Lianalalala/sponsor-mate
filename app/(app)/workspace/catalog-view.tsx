import Link from "next/link";
import { CATALOG_LABELS, catalogDisplayValue, contactStopLabel, selectCatalogRows,
  type CatalogKind, type CatalogRow, type WorkspaceCatalog } from "../../../lib/workspace/catalog-core";

const listColumns: Record<CatalogKind, readonly string[]> = {
  vendors: ["廠商名稱", "聯絡窗口", "主要聯絡方式", "主要聯絡資訊", "Email", "電話", "廠商主動要求停止聯絡"],
  activities: ["活動名稱", "活動日期", "活動狀態", "招商截止日", "合作需求", "企劃書版本"],
  records: ["廠商名稱", "活動名稱", "負責組員", "聯絡狀態", "處理決策", "合作承諾"],
};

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
    ? <span className={`inline-block rounded-md px-2 py-1 text-xs font-semibold ${contactStopLabel(row) === "停止聯絡" ? "bg-[#FBE4E7] text-[#804553]" : "bg-[#FFF7E6] text-[#85515E]"}`}>{contactStopLabel(row)}</span>
    : catalogDisplayValue(catalog, kind, row, column) || "—";
  const composeLink = (row: CatalogRow) => `/workspace/compose?${new URLSearchParams({ vendor: row.id, ...(activity ? { activity } : {}) })}`;

  return <>
    <h1 className="text-3xl font-semibold">{CATALOG_LABELS[kind]}</h1>
    <p className="mt-2 text-sm leading-6 text-[#85515E]">社團資料庫中的正式資料。此頁只供查閱，不會修改資料或寄信。</p>
    <form method="get" className="my-6 grid items-end gap-3 rounded-xl bg-white p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className="min-w-0 text-sm font-medium">搜尋
        <input name="q" defaultValue={query} maxLength={120} placeholder="名稱、聯絡方式或其他資料" className="mt-2 block min-h-11 w-full rounded-lg border border-[#DDB9C0] px-3 py-2 font-normal" />
      </label>
      <label className="min-w-0 text-sm font-medium">活動
        <select name="activity" defaultValue={activity} className="mt-2 block min-h-11 w-full rounded-lg border border-[#DDB9C0] px-3 py-2 font-normal">
          <option value="">全部活動</option>
          {catalog.activities.rows.map(r => <option key={r.id} value={r.id}>{r.values["活動名稱"] || r.id}</option>)}
        </select>
      </label>
      <button type="submit" className="min-h-11 rounded-lg bg-[#9B5263] px-5 py-2 font-medium text-white hover:bg-[#804553]">套用篩選</button>
    </form>
    {selected && <section className="mb-6 rounded-xl border border-[#DDB9C0] bg-white p-5" aria-labelledby="record-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="record-heading" className="min-w-0 break-all font-semibold">資料詳情 · {selected.id}</h2>
        <Link href={link(view.page)} prefetch={false} className="py-2 text-sm text-[#9B5263] underline">關閉詳情</Link>
      </div>
      <p className="mt-1 text-xs text-[#85515E]">資料列 {selected.sheetRow}（含標題與說明列）</p>
      {kind === "vendors" && <Link href={composeLink(selected)} prefetch={false} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[#9B5263] px-4 py-2 text-sm font-medium text-white">建立招商信</Link>}
      {kind === "records" && <nav aria-label="關聯資料" className="mt-4 flex flex-wrap gap-4 text-sm">
        <Link href={`/workspace/vendors?${new URLSearchParams({ id: selected.values["廠商ID"] })}`} prefetch={false} className="text-[#9B5263] underline">查看關聯廠商</Link>
        <Link href={`/workspace/activities?${new URLSearchParams({ id: selected.values["活動ID"] })}`} prefetch={false} className="text-[#9B5263] underline">查看關聯活動</Link>
      </nav>}
      <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {catalog[kind].columns.map(column => <div key={column} className="min-w-0"><dt className="text-xs text-[#85515E]">{column}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value(selected, column)}</dd></div>)}
      </dl>
    </section>}
    <p className="mb-3 text-sm text-[#85515E]">符合篩選 {view.total} 筆 · 第 {view.page}／{view.pageCount} 頁</p>
    {view.rows.length ? <>
      <div className="hidden overflow-x-auto rounded-xl border border-[#DDB9C0] bg-white md:block" role="region" aria-label={`${CATALOG_LABELS[kind]}清單，可橫向捲動`} tabIndex={0}>
        <table className="w-full min-w-[800px] text-left text-sm">
          <caption className="sr-only">{CATALOG_LABELS[kind]}資料，每頁最多 25 筆</caption>
          <thead className="bg-[#FBE4E7]"><tr>{listColumns[kind].map(c => <th key={c} scope="col" className="px-4 py-3 font-medium">{c === "廠商主動要求停止聯絡" ? "停止聯絡" : c}</th>)}<th scope="col" className="px-4 py-3">操作</th></tr></thead>
          <tbody>{view.rows.map(row => <tr key={row.id} className="border-t border-[#FBE4E7]">{listColumns[kind].map(column => <td key={column} className="max-w-64 break-words px-4 py-3">{value(row, column)}</td>)}<td className="whitespace-nowrap px-4 py-3"><Link href={link(view.page, row.id)} prefetch={false} className="block py-2 font-medium text-[#9B5263] underline">查看詳情<span className="sr-only"> {row.id}</span></Link>{kind === "vendors" && <Link href={composeLink(row)} prefetch={false} className="block py-2 font-medium text-[#9B5263] underline">建立招商信<span className="sr-only"> {row.id}</span></Link>}</td></tr>)}</tbody>
        </table>
      </div>
      <ul className="space-y-4 md:hidden" aria-label={`${CATALOG_LABELS[kind]}行動版清單`}>
        {view.rows.map(row => <li key={row.id} className="min-w-0 rounded-xl border border-[#DDB9C0] bg-white p-4">
          <dl className="grid gap-3">{listColumns[kind].map(column => <div key={column} className="min-w-0"><dt className="text-xs text-[#85515E]">{column === "廠商主動要求停止聯絡" ? "停止聯絡" : column}</dt><dd className="mt-1 break-words text-sm">{value(row, column)}</dd></div>)}</dl>
          <Link href={link(view.page, row.id)} prefetch={false} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-[#9B5263] underline">查看詳情<span className="sr-only"> {row.id}</span></Link>
          {kind === "vendors" && <Link href={composeLink(row)} prefetch={false} className="ml-4 inline-flex min-h-11 items-center text-sm font-medium text-[#9B5263] underline">建立招商信<span className="sr-only"> {row.id}</span></Link>}
        </li>)}
      </ul>
    </> : <p className="rounded-xl border border-[#DDB9C0] bg-white p-6 text-sm">{query || activity ? "沒有符合篩選條件的資料。" : "目前尚無資料。"}</p>}
    <nav aria-label="資料分頁" className="mt-4 flex flex-wrap gap-4 text-sm">
      {view.page > 1 && <Link href={link(view.page - 1)} prefetch={false} className="py-2 text-[#9B5263] underline">上一頁</Link>}
      {view.page < view.pageCount && <Link href={link(view.page + 1)} prefetch={false} className="py-2 text-[#9B5263] underline">下一頁</Link>}
      <Link href={`/workspace/${kind}`} prefetch={false} className="py-2 text-[#85515E] underline">清除篩選</Link>
    </nav>
  </>;
}
