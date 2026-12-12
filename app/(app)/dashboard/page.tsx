import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { getWorkspaceCatalog, CATALOG_KINDS, CATALOG_LABELS } from "@/lib/workspace/catalog";
import CatalogNotice from "@/app/workspace/catalog-notice";
import { requireRole } from "../require-role";

export const metadata = { title: "社團首頁", robots: { index: false } };
async function Dashboard() {
  await requireRole("pr_lead");
  const result = await getWorkspaceCatalog(await headers());
  if (result.status !== "ready") return <CatalogNotice status={result.status} />;
  return <main className="px-4 py-8 sm:px-8">
    <h1 className="text-2xl font-semibold">社團首頁</h1>
    <p className="mt-2 text-ink-muted">以下筆數來自已核對的社團資料庫。</p>
    <div className="mt-6 grid gap-4 sm:grid-cols-3">{CATALOG_KINDS.map(kind => <Link key={kind} href={`/workspace/${kind}`} prefetch={false} className="rounded-xl border border-line bg-white p-5">
      <span>{CATALOG_LABELS[kind]}</span><strong className="mt-2 block text-3xl">{result.catalog[kind].rows.length}</strong><span className="mt-3 block text-sm">查看與搜尋 →</span>
    </Link>)}</div>
    <nav aria-label="公關長操作" className="mt-6 flex flex-wrap gap-4">
      <Link href="/import" className="rounded-lg bg-rose-strong px-4 py-3 text-white">DWM 匯入舊資料</Link>
      <Link href="/members" className="rounded-lg border border-line-strong bg-white px-4 py-3">成員與權限</Link>
      <Link href="/start" className="px-4 py-3 underline">社團設定流程</Link>
    </nav>
    <p className="mt-6 text-sm text-ink-muted">新增活動、草稿、逐封審核與寄信尚未開放；這裡不提供模擬成功的操作。</p>
  </main>;
}
export default function DashboardPage() { return <Suspense fallback={<p role="status">正在核對社團資料…</p>}><Dashboard /></Suspense>; }
