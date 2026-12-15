// onboarding「建立資料庫」表單送到這裡。流程寫在 lib/provisioning/flow.ts。

import { createProvisionDeps } from "@/lib/provisioning/deps";
import { handleProvision } from "@/lib/provisioning/flow";
import { provisionResultPath } from "@/lib/onboarding/result-redirect";

export async function POST(request: Request) {
  const deps = createProvisionDeps();
  if (!deps) {
    return new Response(null, { status: 303, headers: { Location: provisionResultPath({ error: "not_configured" }) } });
  }
  return handleProvision(request, deps);
}
