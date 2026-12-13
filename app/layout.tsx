import type { Metadata } from "next";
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
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
