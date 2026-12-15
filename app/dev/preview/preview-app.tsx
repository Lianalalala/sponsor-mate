"use client";

import AppSidebar from "@/components/app-sidebar";

import { AssignmentSection, MailSection } from "./cards";
import { CLUB, LEAD, LEAD_BADGE } from "./data";
import { AnchorNav } from "./frame";
import { PreviewGuard } from "./guard";
import EventsSection from "./events";
import HomeSection from "./home";
import ImportSection from "./import";
import { DangerSection, MembersSection } from "./settings";
import TasksSection from "./tasks";
import VendorsSection from "./vendors";

// /dev/preview：用虛構資料顯示要登入才看得到的畫面（M13）。外框跟 app/(app)/layout.tsx 一樣：左側邊欄＋右邊內容。
// 整頁包在 PreviewGuard 裡：按鈕、選單項目、連結的點擊都在捕獲階段被攔下，不會寫入、不會換頁。

const SETUP = {
  items: [
    { label: "建立活動", done: true, href: "/dashboard" },
    { label: "匯入舊資料", done: true, href: "/import" },
    { label: "邀請組員", done: false, href: "/members" },
    { label: "寄出第一封邀約信", done: false, href: "/dashboard" },
  ],
};

export default function PreviewApp() {
  return (
    <PreviewGuard className="min-h-screen bg-canvas text-body text-text md:flex">
      <AppSidebar role="pr_lead" roleLabel="公關長" clubName={CLUB} userName={LEAD.name} badges={{ "/tasks": LEAD_BADGE }} setup={SETUP} />
      <main className="min-w-0 flex-1">
        <AnchorNav />
        <HomeSection />
        <ImportSection />
        <EventsSection />
        <VendorsSection />
        <AssignmentSection />
        <TasksSection />
        <MailSection />
        <MembersSection />
        <DangerSection />
        <p className="px-4 py-8 text-caption text-text-faint sm:px-6">示範資料全部虛構。這一頁只在開發環境開放，正式環境 404；所有按鈕都不會寫入。</p>
      </main>
    </PreviewGuard>
  );
}
