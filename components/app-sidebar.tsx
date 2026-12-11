"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { MemberRole } from "@/lib/members";

// 共用的左側邊欄：公關長和組員看到不同的選單（D-034）。
// 只是導覽；每一頁在伺服器端會再檢查一次權限，藏起連結不算權限控管。
// 手機寬度時變成頁面最上面的一條，選單橫排。

interface NavItem {
  href: string;
  label: string;
}

const NAV: Record<MemberRole, NavItem[]> = {
  pr_lead: [
    { href: "/dashboard", label: "首頁" },
    { href: "/progress", label: "組員進度" },
    { href: "/vendors", label: "廠商" },
    { href: "/activities", label: "活動" },
    { href: "/members", label: "成員與權限" },
  ],
  member: [
    { href: "/work", label: "我的工作" },
    { href: "/vendors", label: "廠商" },
    { href: "/activities", label: "活動" },
  ],
};

export interface AppSidebarProps {
  role: MemberRole;
  roleLabel: string;
  clubName: string;
  userName: string;
  /** 選單項目旁的數字，例如首頁待處理件數 */
  badges?: Partial<Record<string, number>>;
}

export default function AppSidebar({ role, roleLabel, clubName, userName, badges = {} }: AppSidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      aria-label="側邊欄"
      className="flex flex-col gap-4 border-b border-[#E3E6EA] bg-white px-4 py-4 md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:gap-6 md:border-r md:border-b-0 md:py-5"
    >
      <div className="flex items-baseline justify-between gap-3 px-2 md:block">
        <div>
          <Link href="/" className="text-[17px] font-bold tracking-tight text-[#1B1F24]">sponsor-mate</Link>
          <div className="mt-0.5 text-[13px] text-[#5B6470]">{clubName}</div>
        </div>
        {/* 手機版：名字放在右上角 */}
        <div className="flex items-center gap-2 text-[13px] md:hidden">
          <span className="font-medium">{userName}</span>
          <RoleTag role={role} label={roleLabel} />
        </div>
      </div>

      <nav aria-label="主選單" className="flex flex-wrap gap-1 md:flex-col md:gap-0.5">
        {NAV[role].map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const badge = badges[item.href];
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 ${
                active ? "bg-[#EEF2FC] font-semibold text-[#2952CC]" : "text-[#3F4752] hover:bg-[#F0F1F3]"
              }`}
            >
              {item.label}
              {badge ? (
                <span className="rounded-full bg-[#2952CC] px-2 text-xs text-white">{badge}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto hidden items-center gap-2 border-t border-[#E3E6EA] px-2 pt-3 text-[13px] md:flex">
        <span className="font-medium">{userName}</span>
        <RoleTag role={role} label={roleLabel} />
      </div>
    </aside>
  );
}

function RoleTag({ role, label }: { role: MemberRole; label: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs ${
        role === "pr_lead" ? "bg-[#1B1F24] text-white" : "bg-[#F0F1F3] text-[#3F4752]"
      }`}
    >
      {label}
    </span>
  );
}
