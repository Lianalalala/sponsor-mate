import { headers } from "next/headers";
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
  // 12/12：導覽改由共用側邊欄負責，這裡只保留權限檢查和內容寬度
  return <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8">{children}</div>;
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <main className="min-w-0 flex-1 text-ink">
      <Suspense fallback={<p className="p-6" role="status">正在確認工作區權限…</p>}>
        <WorkspaceGate>{children}</WorkspaceGate>
      </Suspense>
    </main>
  );
}
