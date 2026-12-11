import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CATALOG_KINDS, getWorkspaceCatalog, type CatalogKind } from "@/lib/workspace/catalog";
import CatalogNotice from "../catalog-notice";
import CatalogView from "../catalog-view";

export const metadata: Metadata = { title: "社團資料", robots: { index: false, follow: false } };

async function CatalogContent(props: PageProps<"/workspace/[kind]">) {
  const [params, search] = await Promise.all([props.params, props.searchParams]);
  if (!CATALOG_KINDS.includes(params.kind as CatalogKind)) notFound();
  const kind = params.kind as CatalogKind;
  // URL 只接受顯示用的篩選／已授權 ID；不能改變 Session 或資料來源。
  if (Object.entries(search).some(([key, value]) => !["q", "activity", "page", "id"].includes(key) || typeof value !== "string")) {
    return <p role="alert">查詢條件不正確，請從工作區導航重新開啟。</p>;
  }
  const result = await getWorkspaceCatalog(await headers());
  if (result.status === "not_signed_in") redirect("/login");
  if (result.status !== "ready") return <CatalogNotice status={result.status} />;
  const selected = typeof search.id === "string" ? result.catalog[kind].rows.find(r => r.id === search.id) : undefined;
  if (typeof search.id === "string" && !selected) notFound();
  return <CatalogView catalog={result.catalog} kind={kind} query={typeof search.q === "string" ? search.q.slice(0, 120) : ""}
    activity={typeof search.activity === "string" ? search.activity : ""} page={Number(search.page ?? 1)} selected={selected} />;
}

export default function CatalogPage(props: PageProps<"/workspace/[kind]">) {
  return <Suspense fallback={<p role="status">正在讀取資料與核對權限…</p>}><CatalogContent {...props} /></Suspense>;
}
