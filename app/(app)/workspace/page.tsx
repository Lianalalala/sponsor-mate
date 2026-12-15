import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ButtonLink, Card, CardBody, CardHeader, IconArrowRight, IconImport, PageBody, PageHeader } from "@/components/ui";
import { getWorkspaceCatalog, CATALOG_KINDS, CATALOG_LABELS } from "@/lib/workspace/catalog";
import CatalogNotice from "./catalog-notice";
import { TableSkeleton } from "@/components/ui/skeleton";
import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "公關工作台", robots: { index: false } };
async function WorkspaceContent() {
  await requireRole("member");
  const result = await getWorkspaceCatalog(await headers());
  if (result.status === "not_signed_in") redirect("/login");
  if (result.status !== "ready") return <CatalogNotice status={result.status} />;
  return <>
    <p className="mb-4 text-table text-text-muted">先查看社團目前的廠商、活動與聯絡進度，再決定下一步工作。</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {CATALOG_KINDS.map(kind => <Link key={kind} href={`/workspace/${kind}`} prefetch={false} className="group rounded-card border border-border bg-canvas px-4 py-3 hover:border-border-strong hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose">
        <span className="text-caption font-medium text-text-muted">{CATALOG_LABELS[kind]}</span>
        <strong className="mt-1 block text-display font-semibold tabular-nums text-text">{result.catalog[kind].rows.length}</strong>
        <span className="mt-2 flex items-center gap-1 text-table text-text-muted group-hover:text-text">查看、搜尋與篩選 <IconArrowRight size={12} /></span>
      </Link>)}
    </div>
    {result.user.role === "pr_lead" && <Card className="mt-4">
      <CardHeader title="整理舊資料" actions={<ButtonLink href="/import" size="sm" icon={<IconImport />}>前往匯入頁</ButtonLink>} />
      <CardBody className="text-table text-text-muted">到匯入頁上傳舊資料，核對後再寫進社團資料庫。請保留原始檔案。</CardBody>
    </Card>}
    <p className="mt-4 text-caption text-text-muted">此頁只供查閱，不會寄信或修改社團資料。</p>
  </>;
}
export default function WorkspacePage() {
  return <>
    <PageHeader title="公關工作台" />
    <PageBody>
      <Suspense fallback={<TableSkeleton rows={3} />}><WorkspaceContent /></Suspense>
    </PageBody>
  </>;
}
