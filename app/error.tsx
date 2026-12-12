"use client";
import Link from "next/link";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="mx-auto w-full max-w-lg flex-1 px-4 py-12 text-[#5B3D46]">
    <h1 className="text-2xl font-semibold">暫時無法載入這個頁面</h1>
    <p className="mt-3 leading-7">請稍後重新載入；若持續發生，請聯絡專案開發者確認服務設定與資料庫狀態。（SERVICE_UNAVAILABLE）</p>
    <p className="mt-2 text-sm leading-7">若剛才正在寫入或寄送，請先核對結果，不要重複提交。</p>
    <div className="mt-5 flex flex-wrap gap-4">
      <button type="button" onClick={reset} className="rounded-lg bg-[#9B5263] px-4 py-2 text-white">重新載入頁面</button>
      <Link href="/login" className="py-2 underline">確認登入帳號</Link>
    </div>
  </main>;
}
