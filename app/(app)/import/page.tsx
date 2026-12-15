import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Callout, PageBody, PageHeader } from "@/components/ui";
import { TableSkeleton } from "@/components/ui/skeleton";
import { checkImportAccess } from "@/lib/current-member";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import { openClubSheet } from "@/lib/import/club-sheet";
import { activeImportBatch, activeNoticeOf, listImportHistory, type ActiveBatch, type ImportHistoryRow } from "@/lib/import/history";
import { checkImportSchema, SCHEMA_OUTDATED_MESSAGE } from "@/lib/import/schema-check";

import BatchStatusCard from "./batch-status-card";
import ImportTabs from "./import-tabs";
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

  if (!isDatabaseConfigured()) return <Callout tone="error">匯入功能還沒設定好，請聯絡專案開發者。</Callout>;
  const db = getDb();
  // 資料庫還沒更新（缺 migration）：一開始就說清楚，不讓人上傳到一半才失敗（GOAL-FIX F1）
  let missing: string[] | null = null;
  try {
    missing = await checkImportSchema(db);
  } catch {
    missing = null;
  }
  if (missing === null) return <Callout tone="error">暫時無法讀取系統資料庫，請稍後重新整理。</Callout>;
  if (missing.length > 0) {
    return (
      <Callout tone="error" title="系統資料庫需要更新">
        <p>{SCHEMA_OUTDATED_MESSAGE}</p>
        <p className="mt-1 text-caption text-text-muted">這不會影響社團資料庫裡已經有的資料。</p>
      </Callout>
    );
  }

  // 匯入紀錄＋有沒有寫入中／待核對的批次（重新整理後也要看得到，不能讓人以為沒事又重送）
  let history: ImportHistoryRow[] | null = null;
  let active: ActiveBatch | null = null;
  try {
    [history, active] = await Promise.all([listImportHistory(db, access.user.clubId), activeImportBatch(db, access.user.clubId)]);
  } catch {
    console.error("import page: 讀取匯入紀錄失敗");
    history = null;
  }
  const notice = activeNoticeOf(active);
  return (
    <ImportTabs history={history} status={active && notice ? <BatchStatusCard batchId={active.batchId} {...notice} /> : null}>
      <ImportWorkspace blocked={active !== null} />
    </ImportTabs>
  );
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
