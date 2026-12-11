import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { checkImportAccess } from "@/lib/current-member";
import { openClubSheet } from "@/lib/import/club-sheet";

import VendorImport from "./vendor-import";

export const metadata: Metadata = { title: "匯入廠商資料", robots: { index: false } };

// 匯入廠商與聯絡方式（12/11 Liana、蘇定）：只匯入廠商和聯絡方式，確認欄位對應一次就整批寫入①。
// 頁面先在伺服器端檢查權限；API（/api/import/vendors/*）也會各自再檢查一次。
async function ImportGate() {
  const access = await checkImportAccess(await headers());
  if (!access.allowed && access.status === 401) redirect("/onboarding");
  if (!access.allowed) {
    return <Notice title="沒有權限">匯入廠商資料只開放公關長使用。</Notice>;
  }
  const { user } = access;
  const sheet = user.clubId ? await openClubSheet({ ...user, clubId: user.clubId }) : null;
  if (!sheet || sheet.status !== "ok") {
    return (
      <Notice title={sheet?.status === "no_spreadsheet" ? "還沒有社團資料庫" : "匯入功能還沒設定好"}>
        {sheet?.status === "no_spreadsheet" ? "匯入的資料要寫進社團資料庫，請先建立資料庫。" : "請聯絡專案開發者。"}
      </Notice>
    );
  }
  return <VendorImport />;
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="alert" className="mt-6 rounded-xl border border-line bg-white px-5 py-4">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-ink-muted">{children}</p>
    </div>
  );
}

export default function ImportPage() {
  return (
    <main className="min-h-screen bg-cream px-4 py-10 text-ink">
      <div className="mx-auto max-w-4xl">
        <Link href="/dashboard" className="text-sm text-ink-muted hover:text-ink">← 回首頁</Link>
        <h1 className="mt-3 text-2xl font-medium">匯入廠商資料</h1>
        <p className="mt-2 text-ink-muted">上傳舊的廠商名單（Excel 或 CSV），確認每個欄位對應到哪裡，就會整批寫進社團資料庫的「① 廠商」。</p>
        <Suspense fallback={<p className="mt-6 text-ink-muted">正在確認權限…</p>}>
          <ImportGate />
        </Suspense>
      </div>
    </main>
  );
}
