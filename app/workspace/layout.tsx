import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getCurrentUser } from "@/lib/current-member";
import CatalogNotice from "./catalog-notice";

async function WorkspaceGate({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  let user;
  try { user = await getCurrentUser(requestHeaders); }
  catch { return <CatalogNotice status="unavailable" />; }
  if (!user) redirect("/login");
  if (!user.clubId) return <CatalogNotice status="no_club" />;
  if (user.role !== "pr_lead" && user.role !== "member") return <CatalogNotice status="forbidden" />;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="font-semibold text-[#5B3D46] underline-offset-4 hover:underline">Sponsor Mate</Link>
        <span className="max-w-full break-words text-sm text-[#85515E]">{user.role === "pr_lead" ? "公關長" : "組員"} · {user.name || user.email}</span>
      </header>
      <nav aria-label="公關工作導航" className="mb-8 flex flex-wrap gap-2 border-b border-[#E3C7CD] pb-4 text-sm">
        <Link href="/workspace" prefetch={false} className="rounded-lg bg-white px-4 py-2 font-medium hover:bg-[#F6E5E8]">工作首頁</Link>
        <Link href="/workspace/vendors" prefetch={false} className="rounded-lg bg-white px-4 py-2 hover:bg-[#F6E5E8]">廠商</Link>
        <Link href="/workspace/activities" prefetch={false} className="rounded-lg bg-white px-4 py-2 hover:bg-[#F6E5E8]">活動</Link>
        <Link href="/workspace/records" prefetch={false} className="rounded-lg bg-white px-4 py-2 hover:bg-[#F6E5E8]">往來紀錄</Link>
        {user.role === "pr_lead" && <Link href="/import" className="rounded-lg bg-white px-4 py-2 hover:bg-[#F6E5E8]">匯入資料</Link>}
        <Link href="/login" className="rounded-lg px-4 py-2 text-[#85515E] underline">帳號</Link>
      </nav>
      {children}
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <main className="min-w-0 flex-1 bg-[#FFF7E6] text-[#5B3D46]">
      <Suspense fallback={<p className="p-6" role="status">正在確認工作區權限…</p>}>
        <WorkspaceGate>{children}</WorkspaceGate>
      </Suspense>
    </main>
  );
}
