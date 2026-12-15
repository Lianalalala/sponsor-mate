import { redirect } from "next/navigation";
import { Suspense } from "react";

import { loadOnboarding, pathFor } from "@/lib/onboarding/current";

// /start 不顯示內容，只負責把人帶到該去的地方（12/11）：
// 還沒走完 onboarding 就帶到對應的那一步；走完的公關長去 /dashboard，組員去 /work。
// 連接社團帳號、建立資料庫的 API 完成後都導回這裡，網址上的結果代碼原樣轉給對應的步驟頁顯示。
// 這裡只決定去哪，權限檢查在每一頁和每個 API 的伺服器端。

const pick = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

async function Start(props: PageProps<"/start">) {
  const [ctx, params] = await Promise.all([loadOnboarding(), props.searchParams]);

  const connectError = pick(params.connect_error);
  if (connectError) redirect(`/onboarding/club?connect_error=${encodeURIComponent(connectError)}`);

  const sheet = pick(params.sheet);
  const sheetError = pick(params.sheet_error);
  if ((sheet || sheetError) && ctx.user?.role === "pr_lead") {
    const query = sheet ? `sheet=${encodeURIComponent(sheet)}` : `sheet_error=${encodeURIComponent(sheetError!)}`;
    redirect(`/onboarding/database?${query}`);
  }

  return redirect(pathFor(ctx, pick(params.connect) === "ok"));
}
export default function StartPage(props: PageProps<"/start">) {
  return <Suspense fallback={<p role="status" className="p-6 text-body text-text-muted">正在確認登入後的下一步…</p>}><Start {...props} /></Suspense>;
}
