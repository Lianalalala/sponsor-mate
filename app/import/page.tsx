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

  if (!access.user.clubId) return <p role="status">尚未加入社團，請先完成社團連接。</p>;
  let loaded;
  try {
    const sheet = await openClubSheet({ ...access.user, clubId: access.user.clubId });
    loaded = sheet.status === "ok" ? await loadExisting(sheet.client) : null;
  } catch { loaded = { status: "error" as const, message: "暫時無法讀取匯入所需資料，尚未執行寫入。" }; }
  if (!loaded) return <p role="status">尚無可使用的社團資料庫，請先由公關長完成設定。</p>;
  if (loaded.status !== "ok") return <p role="alert">{loaded.message}</p>;
  return <ImportWorkspace userEmail={access.user.email} existing={loaded.data} />;
}

export default function ImportPage() {
  return (
    <main className="flex-1 bg-[#FFF7E6] px-4 py-10 text-[#5B3D46]">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-semibold">匯入舊資料</h1>
        <Suspense fallback={<p className="mt-6 text-[#46636D]">正在確認權限…</p>}>
          <ImportGate />
        </Suspense>
      </div>
    </main>
  );
}
