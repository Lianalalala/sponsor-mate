import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getWorkspaceCatalog } from "@/lib/workspace/catalog";
import { MANUAL_APPROVAL_NOTICE, MANUAL_LETTER_NOTICE, prepareVendorLetter } from "@/lib/drafts/vendor-letter";
import CatalogNotice from "../catalog-notice";
import LetterEditor from "./letter-editor";

export const metadata: Metadata = { title: "建立招商信 · Sponsor Mate", robots: { index: false, follow: false } };
async function ComposeContent(props: PageProps<"/workspace/compose">) {
  const search = await props.searchParams;
  if (Object.entries(search).some(([key, value]) => !["vendor", "activity"].includes(key) || typeof value !== "string")) {
    return <p role="alert">查詢條件不正確，請從廠商工作區選擇廠商。</p>;
  }
  const result = await getWorkspaceCatalog(await headers());
  if (result.status === "not_signed_in") redirect("/login");
  if (result.status !== "ready") return <CatalogNotice status={result.status} />;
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
  return <>
    <Link href="/workspace/vendors" prefetch={false} className="text-sm text-[#9B5263] underline">回廠商工作區</Link>
    <h1 className="mt-4 text-3xl font-semibold">從廠商資料建立招商信</h1>
    <aside aria-label="使用範圍與人工審核" className="mt-4 space-y-2 rounded-xl border border-[#DDB9C0] bg-[#FFF7E6] p-4 text-sm leading-7 text-[#5B3D46]">
      <p>{MANUAL_LETTER_NOTICE}</p><p>{MANUAL_APPROVAL_NOTICE}</p>
    </aside>
    <form action="/workspace/compose" method="get" className="mt-6 grid items-end gap-4 rounded-xl bg-white p-4 sm:grid-cols-[1fr_1fr_auto]">
      <label className="min-w-0 text-sm font-medium">廠商
        <select name="vendor" defaultValue={vendorId} required className="mt-2 min-h-11 w-full rounded-lg border border-[#DDB9C0] px-3 py-2">
          <option value="">請選擇廠商</option>{result.catalog.vendors.rows.map(row => <option key={row.id} value={row.id}>{row.values["廠商名稱"] || row.id}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-sm font-medium">活動（選填）
        <select name="activity" defaultValue={activityId} className="mt-2 min-h-11 w-full rounded-lg border border-[#DDB9C0] px-3 py-2">
          <option value="">不帶入活動，使用基本公版</option>{result.catalog.activities.rows.map(row => <option key={row.id} value={row.id}>{row.values["活動名稱"] || row.id}</option>)}
        </select>
      </label>
      <button type="submit" disabled={!result.catalog.vendors.rows.length} className="min-h-11 rounded-lg bg-[#9B5263] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">套用選擇並產生公版</button>
      <p className="text-sm leading-6 text-[#85515E] sm:col-span-3">重新套用廠商或活動會取代目前尚未保存的編輯；請先複製需要保留的文字。</p>
    </form>
    {prepared.status === "ready" ? <>
      <section aria-label="本次廠商資料來源" className="mt-6 rounded-xl border border-[#DDB9C0] bg-white p-4 text-sm leading-7">
        <h2 className="font-semibold">{prepared.letter.vendorName}</h2>
        <p>聯絡窗口：{prepared.letter.contactName}</p>
        <p className="break-words">主要聯絡方式：{prepared.letter.contactMethod} {prepared.letter.contactInfo}</p>
        <p className="break-words">來源 Email（尚未人工驗證）：{prepared.letter.sourceEmail || "未提供"}</p>
        <p>活動：{prepared.letter.activityName || "未選擇活動"}</p>
      </section>
      <LetterEditor key={JSON.stringify([vendorId, activityId])} letter={prepared.letter} />
    </> : <p role="status" className="mt-6 rounded-xl border border-[#DDB9C0] bg-white p-5 text-sm leading-7">{messages[prepared.status] || "目前無法建立招商信，請重新確認權限及資料。"}</p>}
  </>;
}
export default function ComposePage(props: PageProps<"/workspace/compose">) {
  return <Suspense fallback={<p role="status">正在讀取廠商、活動與核對社團權限…</p>}><ComposeContent {...props} /></Suspense>;
}
