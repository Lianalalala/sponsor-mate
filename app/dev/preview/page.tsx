import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isLocalToolEnabled } from "@/lib/dev-only";

import PreviewApp from "./preview-app";

export const metadata: Metadata = { title: "畫面預覽", robots: { index: false } };

// 登入後畫面的預覽（M13）：用虛構資料、不能有任何寫入；只在開發環境開放，正式環境 404。
export default function DevPreviewPage() {
  if (!isLocalToolEnabled()) notFound();
  return <PreviewApp />;
}
