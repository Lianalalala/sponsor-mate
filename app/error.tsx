"use client";
import Link from "next/link";

import { Button, buttonClass } from "@/components/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="mx-auto w-full max-w-lg flex-1 px-4 py-12 text-text">
    <div className="rounded-card border border-border bg-canvas px-6 py-6">
      <h1 className="text-title font-semibold">暫時無法載入這個頁面</h1>
      <p className="mt-2 text-body text-text-muted">請稍後重新載入；若持續發生，請聯絡專案開發者確認服務設定與資料庫狀態。（SERVICE_UNAVAILABLE）</p>
      <p className="mt-2 text-table text-text-muted">若剛才正在寫入或寄送，請先核對結果，不要重複提交。</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="primary" onClick={reset}>重新載入頁面</Button>
        <Link href="/login" className={buttonClass("ghost")}>確認登入帳號</Link>
      </div>
    </div>
  </main>;
}
