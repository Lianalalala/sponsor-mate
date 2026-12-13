"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { BrandMark } from "@/app/components/brand-logo";
import type { MemberRole } from "@/lib/members";

// 共用的左側邊欄（12/12 改版，版面參考 Attio；顏色維持米白＋玫瑰色）。
// 理想用法是在首頁跟 Agent 講話；側邊欄用來追蹤狀態，並保留所有手動操作的入口。
// 只是導覽；每一頁在伺服器端會再檢查一次權限，藏起連結不算權限控管。
// 手機寬度時變成頁面最上面的一條，選單橫排。

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  /** false＝不背景預載（Next.js 預設會預載看得到的連結） */
  prefetch?: false;
}
interface NavSection {
  /** 沒有標題的是最上面那一組 */
  title?: string;
  items: NavItem[];
}

// 線條圖示（16px，跟著文字顏色）；不另外安裝圖示套件
const icon = (path: ReactNode) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
);
const ICONS = {
  home: icon(<><path d="M2.5 7.2 8 2.8l5.5 4.4" /><path d="M4 6.2V13h8V6.2" /></>),
  tasks: icon(<><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="m5.5 8 1.8 1.8L10.8 6" /></>),
  mail: icon(<><rect x="2" y="3.5" width="12" height="9" rx="1.5" /><path d="m2.5 4.5 5.5 4 5.5-4" /></>),
  event: icon(<><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></>),
  vendor: icon(<><path d="M2.5 13.5V5.5l5.5-3 5.5 3v8" /><path d="M6 13.5v-4h4v4" /></>),
  record: icon(<><path d="M4 2.5h6l2.5 2.5v8.5H4z" /><path d="M6.5 8h4M6.5 10.5h4" /></>),
  import: icon(<><path d="M8 2.5v7M5 6.5l3 3 3-3" /><path d="M2.5 11v2.5h11V11" /></>),
  members: icon(<><circle cx="6" cy="5.5" r="2.2" /><path d="M2 13c.4-2.2 2-3.5 4-3.5s3.6 1.3 4 3.5" /><path d="M10.5 3.6a2 2 0 0 1 0 3.8M12 9.8c1 .5 1.7 1.6 2 3.2" /></>),
  // 齒輪（線條造型參考 Lucide 的 settings 圖示，ISC 授權）
  settings: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
};

const NAV: Record<MemberRole, NavSection[]> = {
  pr_lead: [
    {
      items: [
        { href: "/dashboard", label: "首頁", icon: ICONS.home },
        { href: "/tasks", label: "待辦", icon: ICONS.tasks },
        { href: "/mail", label: "邀約信", icon: ICONS.mail },
      ],
    },
    {
      title: "紀錄",
      items: [
        { href: "/activities", label: "活動", icon: ICONS.event },
        { href: "/workspace/vendors", label: "廠商", icon: ICONS.vendor },
        { href: "/workspace/records", label: "往來紀錄", icon: ICONS.record },
      ],
    },
    {
      title: "管理",
      items: [
        // 不預載：/import 一載入就會讀社團試算表，背景預載被中斷時會在 log 留下假的「讀取失敗」
        { href: "/import", label: "匯入舊資料", icon: ICONS.import, prefetch: false },
        { href: "/members", label: "成員與權限", icon: ICONS.members },
        { href: "/settings", label: "設定", icon: ICONS.settings },
      ],
    },
  ],
  // 組員版之後再改（12/12：先做公關長版）
  member: [
    {
      items: [{ href: "/work", label: "我的工作", icon: ICONS.tasks }],
    },
    {
      title: "紀錄",
      items: [
        { href: "/workspace/vendors", label: "廠商", icon: ICONS.vendor },
        { href: "/workspace/records", label: "往來紀錄", icon: ICONS.record },
      ],
    },
  ],
};

export interface AppSidebarProps {
  role: MemberRole;
  roleLabel: string;
  clubName: string;
  userName: string;
  /** 選單項目旁的數字，例如待辦件數 */
  badges?: Partial<Record<string, number>>;
}

export default function AppSidebar({ role, roleLabel, clubName, userName, badges = {} }: AppSidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      aria-label="側邊欄"
      className="flex flex-col gap-3 border-b border-line bg-white px-3 py-3 md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:gap-5 md:overflow-y-auto md:border-r md:border-b-0 md:py-4"
    >
      <div className="flex items-center justify-between gap-3 px-2">
        <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
          <BrandMark size={26} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-medium leading-tight text-ink">{clubName || "Sponsor Mate"}</span>
            <span className="block text-[12px] leading-tight text-ink-muted">Sponsor Mate</span>
          </span>
        </Link>
        {/* 手機版：名字放在右上角 */}
        <div className="flex items-center gap-2 text-[13px] md:hidden">
          <span className="font-medium">{userName}</span>
          <RoleTag role={role} label={roleLabel} />
        </div>
      </div>

      <nav aria-label="主選單" className="flex flex-wrap gap-1 md:flex-col md:gap-4">
        {NAV[role].map((section, index) => (
          <div key={section.title ?? index} className="contents md:block">
            {section.title && (
              <p className="hidden px-2 pb-1 text-[12px] font-medium text-ink-faint md:block">{section.title}</p>
            )}
            <ul className="contents md:flex md:flex-col md:gap-0.5">
              {section.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const badge = badges[item.href];
                return (
                  <li key={item.href} className="contents md:block">
                    <Link
                      href={item.href}
                      prefetch={item.prefetch}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] ${
                        active ? "bg-rose-soft font-medium text-rose-strong" : "text-ink hover:bg-[#F7EDE2]"
                      }`}
                    >
                      <span className={active ? "text-rose-strong" : "text-ink-muted"}>{item.icon}</span>
                      <span className="flex-1">{item.label}</span>
                      {badge ? <span className="rounded-full bg-rose-strong px-2 text-xs text-white">{badge}</span> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-auto hidden items-center gap-2 border-t border-line px-2 pt-3 text-[13px] md:flex">
        <span className="min-w-0 flex-1 truncate font-medium">{userName}</span>
        <RoleTag role={role} label={roleLabel} />
      </div>
    </aside>
  );
}

function RoleTag({ role, label }: { role: MemberRole; label: string }) {
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${role === "pr_lead" ? "bg-ink text-white" : "bg-[#F7EDE2] text-ink"}`}>
      {label}
    </span>
  );
}
