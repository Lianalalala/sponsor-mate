import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { checkImportAccess } from "@/lib/current-member";
import { loadExisting, openClubSheet } from "@/lib/import/club-sheet";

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
      <div role="alert" className="mt-6 border-l-4 border-[#B3261E] bg-white px-4 py-3">
        <p className="font-medium">沒有權限</p>
        <p className="mt-1 text-[#46636D]">匯入舊資料只開放公關長使用。需要的話請聯絡你們社團的公關長。</p>
        <Link href="/" className="mt-3 inline-block text-[#0F5C73] underline">回首頁</Link>
      </div>
    );
  }

  // 匯入要寫進社團資料庫，所以先確認已建立，再讀①②③給預覽比對（試算表 ID 從資料庫查，不從網址拿）
  const { user } = access;
  const sheet = user.clubId ? await openClubSheet({ ...user, clubId: user.clubId }) : null;
  if (!sheet || sheet.status !== "ok") {
    return (
      <Notice title={sheet?.status === "no_spreadsheet" ? "還沒有社團資料庫" : "匯入功能還沒設定好"}>
        {sheet?.status === "no_spreadsheet"
          ? "匯入的資料要寫進社團資料庫，請先回首頁按「建立資料庫」。"
          : "請聯絡專案開發者。"}
      </Notice>
    );
  }
  const existing = await loadExisting(sheet.client);
  if (existing.status === "error") return <Notice title="讀不到社團資料庫">{existing.message}</Notice>;

  return <ImportWorkspace userEmail={user.email} existing={existing.data} />;
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="alert" className="mt-6 border-l-4 border-[#B3261E] bg-white px-4 py-3">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-[#46636D]">{children}</p>
      <Link href="/" className="mt-3 inline-block text-[#0F5C73] underline">回首頁</Link>
    </div>
  );
}

export default function ImportPage() {
  return (
    <main className="min-h-screen bg-[#EAF3F5] px-4 py-10 text-[#14323C]">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-semibold">匯入舊資料</h1>
        <Suspense fallback={<p className="mt-6 text-[#46636D]">正在確認權限…</p>}>
          <ImportGate />
        </Suspense>
      </div>
    </main>
  );
}
