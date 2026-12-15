import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/ui";
import { CATALOG_KINDS, CATALOG_LABELS, contactStopLabel, getWorkspaceCatalog, type CatalogKind } from "@/lib/workspace/catalog";
import CatalogNotice from "../catalog-notice";
import CatalogView from "../catalog-view";
import VendorAddForm from "../vendor-add-form";
import VendorEditForm from "../vendor-edit-form";
import { PageSkeleton } from "@/components/ui/skeleton";
import { listAssignments } from "@/lib/assignments/store";
import { buildVendorRows, pickEvent } from "@/lib/assignments/vendor-rows";
import { getDb } from "@/lib/db";
import { listRoster } from "@/lib/members-page/roster";
import { loadDraftSummaries } from "@/lib/tasks/drafts";
import { requireRole } from "../../require-role";
import VendorsTable from "../vendors-table";

export const metadata: Metadata = { title: "社團資料", robots: { index: false, follow: false } };

async function CatalogContent(props: PageProps<"/workspace/[kind]">) {
  // 先用頁面共用的權限檢查（跟側邊欄同一次查詢）；讀資料時 getWorkspaceCatalog 會再核對一次
  const user = await requireRole("member");
  const [params, search] = await Promise.all([props.params, props.searchParams]);
  if (!CATALOG_KINDS.includes(params.kind as CatalogKind)) notFound();
  const kind = params.kind as CatalogKind;
  const title = CATALOG_LABELS[kind];
  // URL 只接受顯示用的篩選／已授權 ID；不能改變 Session 或資料來源。
  if (Object.entries(search).some(([key, value]) => !["q", "activity", "page", "id", "filter"].includes(key) || typeof value !== "string")) {
    return <><PageHeader title={title} /><PageBody><p role="alert" className="text-body text-red-fg">查詢條件不正確，請從工作區導航重新開啟。</p></PageBody></>;
  }
  const result = await getWorkspaceCatalog(await headers());
  if (result.status === "not_signed_in") redirect("/login");
  if (result.status !== "ready") return <><PageHeader title={title} /><PageBody><CatalogNotice status={result.status} /></PageBody></>;
  const selected = typeof search.id === "string" ? result.catalog[kind].rows.find(r => r.id === search.id) : undefined;
  if (typeof search.id === "string" && !selected) notFound();
  // 12/12：公關長可以在「廠商」頁手動新增廠商（API 也會再檢查是不是公關長）
  const canAdd = kind === "vendors" && user.role === "pr_lead" && result.user.role === "pr_lead";
  const v = selected?.values ?? {};
  const edit = canAdd && selected ? <VendorEditForm key={selected.id} initial={{
    id: selected.id, name: v["廠商名稱"] ?? "", email: v["Email"] ?? "", phone: v["電話"] ?? "",
    contactPerson: v["聯絡窗口"] ?? "", note: v["備註"] ?? "", stopContact: v["廠商主動要求停止聯絡"] === "是",
  }} /> : null;
  // M7：廠商頁改成 Attio 式表格（分配、狀態、詳情面板）；活動、往來紀錄維持原本的查閱畫面
  if (kind === "vendors" && result.user.clubId) {
    const clubId = result.user.clubId;
    const db = getDb();
    const events = result.catalog.activities.rows.map((r) => ({ id: r.id, name: r.values["活動名稱"] || r.id, status: r.values["活動狀態"] ?? "" }));
    const eventId = pickEvent(events, typeof search.activity === "string" ? search.activity : null);
    const [assignments, drafts, roster] = await Promise.all([
      listAssignments(db, clubId), loadDraftSummaries(db, clubId), listRoster(db, clubId),
    ]);
    const rows = buildVendorRows({
      vendors: result.catalog.vendors.rows.map((r) => ({
        id: r.id, name: r.values["廠商名稱"] ?? r.id, email: r.values["Email"] ?? "", phone: r.values["電話"] ?? "",
        contactMethod: r.values["主要聯絡方式"] ?? "", contactInfo: r.values["主要聯絡資訊"] ?? "", contactPerson: r.values["聯絡窗口"] ?? "",
        note: r.values["備註"] ?? "", stopContact: contactStopLabel(r) === "停止聯絡",
      })),
      events, assignments, drafts, eventId,
    });
    return <VendorsTable
      rows={rows}
      events={events.filter((e) => e.status !== "歷史").map(({ id, name }) => ({ id, name }))}
      eventId={eventId}
      members={roster.map((m) => ({ email: m.email, name: m.displayName || m.email }))}
      me={user.email.toLowerCase()}
      role={user.role}
      addButton={canAdd ? (selected ? edit : <VendorAddForm />) : undefined}
      initialSelectedId={selected?.id}
      initialFilter={typeof search.filter === "string" ? search.filter : undefined}
    />;
  }
  // 新增／修改廠商的按鈕放在頁首右側，按下後用對話框填寫
  return <>
    <PageHeader title={title} actions={canAdd ? (selected ? edit : <VendorAddForm />) : undefined} />
    <PageBody>
      <CatalogView catalog={result.catalog} kind={kind} query={typeof search.q === "string" ? search.q.slice(0, 120) : ""}
        activity={typeof search.activity === "string" ? search.activity : ""} page={Number(search.page ?? 1)} selected={selected} />
    </PageBody>
  </>;
}

export default function CatalogPage(props: PageProps<"/workspace/[kind]">) {
  return <Suspense fallback={<PageSkeleton variant="table" />}><CatalogContent {...props} /></Suspense>;
}
