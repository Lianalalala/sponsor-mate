import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";

import { RouteProgress } from "@/components/ui/route-progress";
import { ToastProvider } from "@/components/ui/toast";

// Latin 用 Inter（next/font 內建，不是新套件）；中文接系統字（見 globals.css 的 --font-sans）
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  applicationName: "Sponsor Mate",
  title: {
    default: "Sponsor Mate｜最強一人公關部",
    template: "%s｜Sponsor Mate",
  },
  description: "給大學社團公關部的 AI 招商助理：從名單傳承到寄信，招商流程一站完成。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className={`h-full antialiased ${inter.variable}`}>
      <body className="flex min-h-full flex-col bg-canvas text-body text-text">
        {/* F3：全站換頁進度條（頁面最上方的細玫瑰色線）。用到 useSearchParams，所以包一層 Suspense */}
        <Suspense fallback={null}>
          <RouteProgress />
        </Suspense>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
