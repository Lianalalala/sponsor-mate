// Google 授權完成後導回這裡（要加進 Google Cloud 的 Authorized redirect URIs）。
// 流程寫在 lib/club-connect/flow.ts。

import { connection } from "next/server";
import { createConnectDeps } from "@/lib/club-connect/deps";
import { handleCallback } from "@/lib/club-connect/flow";
import { connectResultPath } from "@/lib/onboarding/result-redirect";

export async function GET(request: Request) {
  // 一定要在每次請求時執行。沒有這行的話，build 時環境變數不齊，
  // Next.js 會把「還沒設定完成」的 303 預先產生成固定回應，之後補上變數也不會變。
  await connection();
  const deps = createConnectDeps();
  if (!deps) {
    return new Response(null, { status: 303, headers: { Location: connectResultPath({ error: "not_configured" }) } });
  }
  return handleCallback(request, deps);
}
