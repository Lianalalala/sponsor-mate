"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ui } from "@/components/onboarding/shell";
import { authClient } from "@/lib/auth-client";

export function GoogleSignIn() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={ui.primary}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void authClient.signIn.social({ provider: "google", callbackURL: "/start", errorCallbackURL: "/onboarding?error=1" });
      }}
    >
      {busy ? "正在前往 Google…" : "使用 Google 帳號登入"}
    </button>
  );
}

/** 換一個 Google 帳號：先登出，回到同一頁會出現「使用 Google 帳號登入」 */
export function SwitchAccount() {
  const router = useRouter();
  return (
    <button type="button" className={ui.quiet} onClick={() => void authClient.signOut().then(() => router.refresh())}>
      換一個帳號
    </button>
  );
}
