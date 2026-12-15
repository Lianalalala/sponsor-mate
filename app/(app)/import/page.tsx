import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Callout, PageBody, PageHeader } from "@/components/ui";
import { checkImportAccess } from "@/lib/current-member";
import { loadExisting, openClubSheet } from "@/lib/import/club-sheet";

import ImportWorkspace from "./import-workspace";
import { TableSkeleton } from "@/components/ui/skeleton";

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
        <Link href="/" className="mt-2 inline-block text-text underline">回首頁</Link>
      </Callout>
    );
  }

  if (!access.user.clubId) return <Callout tone="info">尚未加入社團，請先完成社團連接。</Callout>;
  let loaded;
  try {
    const sheet = await openClubSheet({ ...access.user, clubId: access.user.clubId });
    loaded = sheet.status === "ok" ? await loadExisting(sheet.client) : null;
  } catch { loaded = { status: "error" as const, message: "暫時無法讀取匯入所需資料，尚未執行寫入。" }; }
  if (!loaded) return <Callout tone="info">尚無可使用的社團資料庫，請先由公關長完成設定。</Callout>;
  if (loaded.status !== "ok") return <Callout tone="error">{loaded.message}</Callout>;
  return <ImportWorkspace userEmail={access.user.email} existing={loaded.data} />;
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
