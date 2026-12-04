import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import AppSidebar from "@/components/app-sidebar";
import { getCurrentUser } from "@/lib/current-member";
import { ROLE_LABEL } from "@/lib/members";
import { memberPageData } from "@/lib/member-page/mock-data";

// 登入後各頁共用的外框：左側邊欄＋右邊內容。
// 這裡只讀登入者來「顯示」側邊欄；權限檢查在每一頁的 requireRole 做
// （Next.js 文件提醒 layout 換頁時不會重跑，不能拿來擋權限）。
async function Sidebar() {
  const user = await getCurrentUser(await headers());
  if (!user?.role) return null; // 頁面本身會把人導走
  return (
    <AppSidebar
      role={user.role}
      roleLabel={ROLE_LABEL[user.role]}
      // 社團名稱先用假資料；之後改成依登入者的社團讀
      clubName={memberPageData.clubName}
      userName={user.name || user.email}
    />
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F6F7F9] text-sm text-[#1B1F24] md:flex">
      <Suspense fallback={<div aria-hidden="true" className="bg-white md:h-screen md:w-56 md:shrink-0 md:border-r md:border-[#E3E6EA]" />}>
        <Sidebar />
      </Suspense>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
