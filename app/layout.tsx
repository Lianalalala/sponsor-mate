import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "最強一人公關部",
  description: "社團公關部的招商小幫手",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
