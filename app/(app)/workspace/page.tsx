import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getWorkspaceCatalog, CATALOG_KINDS, CATALOG_LABELS } from "@/lib/workspace/catalog";
import CatalogNotice from "./catalog-notice";

export const metadata: Metadata = { title: "公關工作台", robots: { index: false } };
async function WorkspaceContent() {
  const result = await getWorkspaceCatalog(await headers());
  if (result.status === "not_signed_in") redirect("/login");
  if (result.status !== "ready") return <CatalogNotice status={result.status} />;
  return <>
    <p className="mb-6 leading-7 text-[#85515E]">先查看社團目前的廠商、活動與聯絡進度，再決定下一步工作。</p>
    <div className="grid gap-4 sm:grid-cols-3">
      {CATALOG_KINDS.map(kind => <Link key={kind} href={`/workspace/${kind}`} prefetch={false} className="rounded-xl border border-[#E3C7CD] bg-white p-5 hover:border-[#975766] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#975766]">
        <span className="text-sm text-[#85515E]">{CATALOG_LABELS[kind]}</span>
        <strong className="mt-2 block text-3xl">{result.catalog[kind].rows.length}</strong>
        <span className="mt-4 block text-sm text-[#975766]">查看、搜尋與篩選 →</span>
      </Link>)}
    </div>
    {result.user.role === "pr_lead" && <section className="mt-6 rounded-xl bg-white p-5">
      <h2 className="font-semibold">整理舊資料</h2>
      <p className="mt-2 text-sm leading-7 text-[#85515E]">匯入頁可整理及確認資料；確認後的正式儲存目前尚未開放。請保留原始檔案。</p>
      <Link href="/import" className="mt-3 inline-block text-sm font-medium text-[#975766] underline">前往匯入頁</Link>
    </section>}
    <p className="mt-6 text-sm leading-7 text-[#85515E]">目前開放資料查閱。新增、編輯、草稿審核與寄件功能尚未開放；此頁不會寄信或修改社團資料。</p>
  </>;
}
export default function WorkspacePage() {
  return <>
    <h1 className="mb-5 text-3xl font-semibold">公關工作台</h1>
    <Suspense fallback={<p role="status">正在讀取社團資料…</p>}><WorkspaceContent /></Suspense>
  </>;
}
