import Link from "next/link";
import type { CatalogFailure } from "@/lib/workspace/catalog";

const messages: Record<CatalogFailure, string> = {
  not_signed_in: "請先登入，再查看社團資料。",
  no_club: "請先連接社團，或請公關長將你加入成員名單。",
  forbidden: "目前的帳號沒有這份社團資料的查閱權限，請重新登入確認。",
  needs_setup: "目前還沒有可讀取的社團資料庫，請先由公關長完成資料庫設定。",
  not_configured: "社團資料連線目前無法使用，請聯絡公關長或系統管理者確認設定。",
  database_error: "暫時無法取得社團資料連線，請稍後重新載入。",
  authorization_required: "社團 Google 帳號授權需要更新，請公關長確認授權狀態。",
  read_failed: "這次未能讀取社團資料，請稍後重新載入。",
  schema_mismatch: "社團資料表欄位與系統需求不一致，請公關長先核對資料表。",
  unavailable: "暫時無法載入工作資料，請稍後重新載入。",
  data_invalid: "社團資料有重複識別碼、缺漏關聯或欄位異常，請公關長先核對原始資料。",
};
export default function CatalogNotice({ status }: { status: CatalogFailure }) {
  return (
    <section role="status" className="rounded-xl border border-[#E3C7CD] bg-white p-5">
      <h2 className="font-semibold">目前無法顯示社團資料</h2>
      <p className="mt-2 text-sm leading-7 text-[#85515E]">{messages[status]}</p>
      <p className="mt-2 text-sm text-[#85515E]">這不代表資料庫是空的；載入完成前不顯示筆數。</p>
      <div className="mt-4 flex flex-wrap gap-4 text-sm font-medium text-[#975766]">
        <form action="/workspace" method="get"><button type="submit" className="underline">重新載入工作首頁</button></form>
        <Link href="/" className="underline">回首頁／連接社團</Link>
        <Link href="/login" className="underline">確認登入帳號</Link>
      </div>
    </section>
  );
}
