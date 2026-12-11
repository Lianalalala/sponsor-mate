import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { loadExisting, openClubSheet } from "@/lib/import/club-sheet";
import type { ExistingSheetData } from "@/lib/sheets/existing-read";

import { requireRole } from "../require-role";

export const metadata: Metadata = { title: "首頁", robots: { index: false } };

// 公關長首頁（D-034）：只有公關長能進，組員會被帶回 /work。
// 只顯示社團試算表裡的真資料（12/11 Liana 定：介面上不出現假資料）。
// 新社團什麼都沒有，就顯示空白狀態和三個起點：匯入、建立活動、邀請組員。
async function Dashboard() {
  const user = await requireRole("pr_lead");
  if (!user.clubId) return <Message title="還沒有社團" body="請先完成社團設定。" href="/start" action="繼續設定" />;
  const sheet = await openClubSheet({ ...user, clubId: user.clubId });
  if (sheet.status !== "ok") {
    return sheet.status === "no_spreadsheet" ? (
      <Message title="還沒有社團資料庫" body="建立資料庫之後，廠商和活動會顯示在這裡。" href="/onboarding/database" action="建立資料庫" />
    ) : (
      <Message title="系統還沒設定好" body="請聯絡專案開發者。" />
    );
  }
  const loaded = await loadExisting(sheet.client);
  if (loaded.status === "error") return <Message title="讀不到社團資料庫" body={loaded.message} />;
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${sheet.spreadsheetId}/edit`;
  return <Overview data={loaded.data} sheetUrl={sheetUrl} />;
}

function Overview({ data, sheetUrl }: { data: ExistingSheetData; sheetUrl: string }) {
  const empty = data.vendors.length === 0 && data.events.length === 0;
  return (
    <div className="px-4 py-6 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-medium">首頁</h1>
        <a href={sheetUrl} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm text-ink-muted underline-offset-4 hover:underline">
          查看社團資料庫
        </a>
      </div>

      {empty ? (
        <section className="mt-6 rounded-2xl border border-line bg-white px-6 py-14 text-center">
          <p className="text-lg font-medium">還沒有任何活動和廠商</p>
          <p className="mt-2 text-ink-muted">先匯入歷屆的廠商名單，或直接建立這學期的活動。</p>
          <div className="mx-auto mt-8 flex max-w-md flex-col gap-3">
            <StartActions />
          </div>
        </section>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-3">
            <StartActions compact />
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Stat label="活動" value={data.events.filter((e) => e.status !== "歷史").length} note={`另有 ${data.events.filter((e) => e.status === "歷史").length} 個過去活動`} />
            <Stat label="廠商" value={data.vendors.length} note={`${data.vendors.filter((v) => v.stopContact).length} 家要求停止聯絡`} />
            <Stat label="往來紀錄" value={data.records.length} />
          </div>
          <section className="mt-8">
            <h2 className="font-medium">活動</h2>
            {data.events.length === 0 ? (
              <p className="mt-3 text-ink-muted">還沒有活動。</p>
            ) : (
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
                {data.events.map((event) => (
                  <li key={event.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1 truncate">{event.name}</span>
                    <StatusTag status={event.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="mt-8">
            <h2 className="font-medium">廠商（{data.vendors.length}）</h2>
            {data.vendors.length === 0 ? (
              <p className="mt-3 text-ink-muted">還沒有廠商。</p>
            ) : (
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
                {data.vendors.map((vendor) => (
                  <li key={vendor.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1 truncate">{vendor.name}</span>
                    {vendor.contactMethod && <span className="text-sm text-ink-muted">{vendor.contactMethod}</span>}
                    {vendor.stopContact && <span className="rounded bg-[#FCEBE6] px-2 py-0.5 text-xs text-[#B4361F]">停止聯絡</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function StartActions({ compact = false }: { compact?: boolean }) {
  const base = compact ? "rounded-lg px-4 py-2 text-sm" : "rounded-lg px-5 py-3";
  return (
    <>
      <Link href="/import" className={`${base} bg-rose-strong font-medium text-white hover:bg-rose-hover`}>
        匯入廠商資料
      </Link>
      <Link href="/activities" className={`${base} border border-line-strong bg-white text-ink hover:bg-cream`}>
        建立新活動
      </Link>
      <Link href="/onboarding/invite" className={`${base} border border-line-strong bg-white text-ink hover:bg-cream`}>
        邀請組員
      </Link>
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-medium">{value}</p>
      {note && <p className="mt-1 text-xs text-ink-muted">{note}</p>}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  籌備中: "bg-sand text-ink-muted",
  招商中: "bg-rose-soft text-rose-strong",
  招商結束: "bg-[#FFF3D6] text-[#8A5A00]",
  活動結束: "bg-[#E7F5EC] text-[#1E6B3A]",
  歷史: "bg-[#F7EDE2] text-ink-muted",
};

function StatusTag({ status }: { status: string }) {
  return <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[status] ?? "bg-sand text-ink-muted"}`}>{status || "未填狀態"}</span>;
}

function Message({ title, body, href, action }: { title: string; body: string; href?: string; action?: string }) {
  return (
    <div className="px-4 py-6 sm:px-8">
      <section className="mt-6 rounded-2xl border border-line bg-white px-6 py-12 text-center">
        <p className="text-lg font-medium">{title}</p>
        <p className="mt-2 text-ink-muted">{body}</p>
        {href && action && (
          <Link href={href} className="mt-6 inline-block rounded-lg bg-rose-strong px-5 py-3 font-medium text-white hover:bg-rose-hover">
            {action}
          </Link>
        )}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在讀取社團資料庫…</p>}>
      <Dashboard />
    </Suspense>
  );
}
