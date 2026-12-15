import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isLocalToolEnabled } from "@/lib/dev-only";

import UiGallery from "./gallery";

export const metadata: Metadata = { title: "元件總覽", robots: { index: false } };

// 設計系統元件總覽（M1）：只在開發環境開放，正式環境 404。
export default function DevUiPage() {
  if (!isLocalToolEnabled()) notFound();
  return <UiGallery />;
}
