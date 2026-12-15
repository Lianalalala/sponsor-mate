import { redirect } from "next/navigation";
import { Suspense } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";
import { loadOnboarding, pathFor } from "@/lib/onboarding/current";

// /start 不顯示內容，只負責把人帶到該去的地方（12/11）：
// 還沒走完 onboarding 就帶到對應的那一步；走完的公關長與組員都去 /dashboard（M8）。
// 連接社團帳號成功（?connect=ok）會導回這裡；其他結果代碼現在由 API 直接導到對應步驟（F3），
// 這裡仍保留轉送，讓舊連結也能用。等待時顯示 onboarding 骨架（跟 onboarding 頁同版型），不是一行字或空白頁。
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
  return <Suspense fallback={<OnboardingSkeleton label="正在確認登入後的下一步" />}><Start {...props} /></Suspense>;
}
