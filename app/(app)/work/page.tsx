import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "../require-role";

export const metadata = { title: "我的工作", robots: { index: false } };
async function Work() {
  await requireRole("member");
  return <main className="px-4 py-8 sm:px-8">
    <h1 className="text-2xl font-semibold">我的工作</h1>
    <p className="mt-3 leading-7">先從社團資料工作區查看廠商、活動與往來進度。</p>
    <Link href="/workspace/records" className="mt-5 inline-block rounded-lg bg-rose-strong px-4 py-3 text-white">查看正式往來紀錄</Link>
    <p className="mt-5 text-sm text-ink-muted">個人分配、草稿送審與寄信尚未開放。此頁不會模擬寄出、核准、解除待確認或保存任務。</p>
  </main>;
}
export default function WorkPage() { return <Suspense fallback={<p role="status">正在確認工作權限…</p>}><Work /></Suspense>; }
