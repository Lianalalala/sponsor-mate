import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Callout, PageBody, PageHeader } from "@/components/ui";
import { TableSkeleton } from "@/components/ui/skeleton";
import { checkImportAccess } from "@/lib/current-member";
import { openClubSheet } from "@/lib/import/club-sheet";

import ImportWorkspace from "./import-workspace";

export const metadata: Metadata = {
  title: "匯入舊資料",
  robots: { index: false },
};

// 頁面先在伺服器端檢查權限；API（/api/import/*）也會各自再檢查一次。
async function ImportGate() {
  const access = await checkImportAccess(await headers());

  if (!access.allowed && access.status === 401) redirect("/login");

  if (!access.allowed) {
    return (
      <Callout tone="error" title="沒有權限">
        <p>匯入舊資料只開放公關長使用。需要的話請聯絡你們社團的公關長。</p>
        <Link href="/dashboard" className="mt-2 inline-block text-text underline">回首頁</Link>
      </Callout>
    );
  }

  if (!access.user.clubId) return <Callout tone="info">尚未加入社團，請先完成社團連接。</Callout>;
  // 只確認社團資料庫存在；廠商名單和封存區的內容由各支 API 在伺服器端讀
  let ready = false;
  try {
    ready = (await openClubSheet({ ...access.user, clubId: access.user.clubId })).status === "ok";
  } catch {
    return <Callout tone="error">暫時無法連到社團資料庫，請稍後重新整理。</Callout>;
  }
  if (!ready) return <Callout tone="info">尚無可使用的社團資料庫，請先由公關長完成設定。</Callout>;
  return <ImportWorkspace />;
}

export default function ImportPage() {
  return (
    <main className="flex-1 text-text">
      <PageHeader title="匯入舊資料" />
      <PageBody>
        <Suspense fallback={<TableSkeleton rows={4} />}>
          <ImportGate />
        </Suspense>
      </PageBody>
    </main>
  );
}
