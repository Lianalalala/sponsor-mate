import type { Metadata } from "next";
import Link from "next/link";
import BrandLogo from "./components/brand-logo";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "Sponsor Mate",
  title: {
    default: "Sponsor Mate｜最強一人公關部",
    template: "%s｜Sponsor Mate",
  },
  description: "最強一人公關部，社團公關部的招商小幫手。讓廠商資料整理與合作聯繫更有條理。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-[#FFF7E6] text-[#5B3D46]">
        <header className="border-b border-[#EBD4D6] bg-[#FFF7E6]">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
            <Link
              href="/"
              aria-label="Sponsor Mate 最強一人公關部，回首頁"
              className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#9B5263]"
            >
              <BrandLogo />
            </Link>
            <nav aria-label="網站導覽">
              <Link
                href="/login"
                aria-label="登入或管理帳號"
                className="inline-flex min-h-10 items-center rounded-full border border-[#DDB9C0] px-4 text-sm font-medium text-[#85515E] transition-colors hover:bg-[#FBE4E7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9B5263]"
              >
                <span className="hidden sm:inline">登入／</span>帳號
              </Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
