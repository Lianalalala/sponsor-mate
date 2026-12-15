import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getWorkspaceCatalog } from "@/lib/workspace/catalog";
import { MANUAL_APPROVAL_NOTICE, MANUAL_LETTER_NOTICE, prepareVendorLetter } from "@/lib/drafts/vendor-letter";
import CatalogNotice from "../catalog-notice";
import LetterEditor from "./letter-editor";

// 註：這個檔案會被 lib/drafts/__tests__ 直接轉譯測試，測試只允許指定的模組，
// 所以不從 @/components/ui 匯入；頁首與欄位的 class 與 <PageHeader>／<PageBody>／<Select>／<Button> 相同。

export const metadata: Metadata = { title: "建立招商信 · Sponsor Mate", robots: { index: false, follow: false } };

const control =
  "block w-full rounded-control border border-border-strong bg-canvas text-body text-text " +
  "focus:border-rose focus:outline-none focus:ring-2 focus:ring-rose-soft disabled:cursor-not-allowed disabled:bg-subtle";
const primaryButton =
  "inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-control bg-rose-strong px-3 text-body font-medium text-canvas hover:bg-rose-hover " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose disabled:pointer-events-none disabled:opacity-50";

/** 同 <PageHeader crumbs={[{ label: "廠商", href: "/workspace/vendors" }]} title="建立招商信" /> ＋ <PageBody> */
function Frame({ children }: { children: ReactNode }) {
  return <>
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-canvas px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-1.5 text-body">
        <span className="flex items-center gap-1.5 text-text-muted">
          <Link href="/workspace/vendors" prefetch={false} className="hover:text-text">廠商</Link>
          <span aria-hidden="true" className="text-text-faint">/</span>
        </span>
        <h1 className="truncate font-semibold text-text">從廠商資料建立招商信</h1>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">{children}</div>
  </>;
}

async function ComposeContent(props: PageProps<"/workspace/compose">) {
  const search = await props.searchParams;
  if (Object.entries(search).some(([key, value]) => !["vendor", "activity"].includes(key) || typeof value !== "string")) {
    return <Frame><p role="alert" className="text-body text-red-fg">查詢條件不正確，請從廠商工作區選擇廠商。</p></Frame>;
  }
  const result = await getWorkspaceCatalog(await headers());
  if (result.status === "not_signed_in") redirect("/login");
  if (result.status !== "ready") return <Frame><CatalogNotice status={result.status} /></Frame>;
  const vendorId = typeof search.vendor === "string" ? search.vendor : "";
  const activityId = typeof search.activity === "string" ? search.activity : "";
  const prepared = prepareVendorLetter(result, vendorId, activityId);
  const messages: Record<string, string> = {
    no_vendor: result.catalog.vendors.rows.length ? "請先選擇一間廠商。" : "社團資料庫目前沒有廠商，尚無法建立招商信。",
    vendor_not_found: "找不到可供目前帳號使用的廠商，請回廠商工作區重新選擇。",
    activity_not_found: "找不到目前社團的活動，請重新選擇活動。",
    contact_blocked: "此廠商已停止聯絡，或停止聯絡狀態尚未確認。請先由公關長核對資料，本頁不產生招商信。",
    incomplete: "廠商或活動名稱缺漏／格式不適用，請先由公關長核對資料，不會補造內容。",
  };
  return <Frame>
    <aside aria-label="使用範圍與人工審核" className="space-y-1 rounded-card border border-orange-bg bg-orange-bg/50 px-3 py-2.5 text-table text-text">
      <p>{MANUAL_LETTER_NOTICE}</p><p>{MANUAL_APPROVAL_NOTICE}</p>
    </aside>
    <form action="/workspace/compose" method="get" className="mt-4 grid items-end gap-3 rounded-card border border-border bg-canvas px-4 py-3 sm:grid-cols-[1fr_1fr_auto]">
      <label className="min-w-0 text-table font-medium text-text">廠商
        <select name="vendor" defaultValue={vendorId} required className={`mt-1 h-8 px-2 font-normal ${control}`}>
          <option value="">請選擇廠商</option>{result.catalog.vendors.rows.map(row => <option key={row.id} value={row.id}>{row.values["廠商名稱"] || row.id}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-table font-medium text-text">活動（選填）
        <select name="activity" defaultValue={activityId} className={`mt-1 h-8 px-2 font-normal ${control}`}>
          <option value="">不帶入活動，使用基本公版</option>{result.catalog.activities.rows.map(row => <option key={row.id} value={row.id}>{row.values["活動名稱"] || row.id}</option>)}
        </select>
      </label>
      <button type="submit" disabled={!result.catalog.vendors.rows.length} className={primaryButton}>套用選擇並產生公版</button>
      <p className="text-caption text-text-muted sm:col-span-3">重新套用廠商或活動會取代目前尚未保存的編輯；請先複製需要保留的文字。</p>
    </form>
    {prepared.status === "ready" ? <>
      <section aria-label="本次廠商資料來源" className="mt-4 rounded-card border border-border bg-canvas px-4 py-3 text-table text-text">
        <h2 className="text-body font-semibold">{prepared.letter.vendorName}</h2>
        <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <div className="min-w-0"><dt className="inline text-text-muted">聯絡窗口：</dt><dd className="inline">{prepared.letter.contactName}</dd></div>
          <div className="min-w-0 break-words"><dt className="inline text-text-muted">主要聯絡方式：</dt><dd className="inline">{prepared.letter.contactMethod} {prepared.letter.contactInfo}</dd></div>
          <div className="min-w-0 break-words"><dt className="inline text-text-muted">來源 Email（尚未人工驗證）：</dt><dd className="inline">{prepared.letter.sourceEmail || "未提供"}</dd></div>
          <div className="min-w-0"><dt className="inline text-text-muted">活動：</dt><dd className="inline">{prepared.letter.activityName || "未選擇活動"}</dd></div>
        </dl>
      </section>
      <LetterEditor key={JSON.stringify([vendorId, activityId])} letter={prepared.letter} />
    </> : <div role="status" className="mt-4 flex flex-col items-center justify-center rounded-card border border-border bg-canvas px-6 py-12 text-center">
      <p className="max-w-md text-body text-text">{messages[prepared.status] || "目前無法建立招商信，請重新確認權限及資料。"}</p>
    </div>}
  </Frame>;
}
export default function ComposePage(props: PageProps<"/workspace/compose">) {
  return <Suspense fallback={<div role="status" aria-label="正在載入" className="h-12 border-b border-border" />}><ComposeContent {...props} /></Suspense>;
}
