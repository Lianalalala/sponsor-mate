"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";

import { authClient } from "@/lib/auth-client";

// 樣式和 components/ui/button 的 primary／ghost 一致；這裡不 import 元件，
// 因為 lib/__tests__/auth-buttons.test.ts 直接轉譯這個檔案，要求按鈕是原生 <button>。
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose";
const primary =
  "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-control bg-rose-strong px-3 text-body font-medium text-canvas transition-colors hover:bg-rose-hover disabled:opacity-50 " + focus;
const quiet =
  "inline-flex h-7 items-center rounded-control px-2 text-table text-text-muted transition-colors hover:bg-hover hover:text-text disabled:opacity-50 " + focus;

export function SignInButton({ callbackURL = "/" }: { callbackURL?: "/" | "/start" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
    <button
      type="button"
      className={primary}
      disabled={busy}
      onClick={async () => {
        setBusy(true); setError("");
        try {
          const result = await authClient.signIn.social({
          provider: "google",
          callbackURL,
          errorCallbackURL: "/login?error=1",
          });
          if (result.error) throw new Error();
        } catch {
          setError("目前無法開始 Google 登入，請稍後重試或聯絡專案開發者。"); setBusy(false);
        }
      }}
    >
      {busy ? "正在前往 Google…" : "使用 Google 帳號登入"}
    </button>
    {error && <p role="alert" className="mt-2 text-table text-red-fg">{error}</p>}
    </>
  );
}

export function SignOutButton({ label = "登出" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
    <button
      type="button"
      className={quiet}
      disabled={busy}
      onClick={async () => {
        setBusy(true); setError("");
        try {
          const result = await authClient.signOut();
          if (result.error) throw new Error();
          startTransition(() => { router.replace("/login"); router.refresh(); });
        } catch { setError("登出沒有完成，請稍後再試。"); setBusy(false); }
      }}
    >
      {busy ? "正在登出…" : label}
    </button>
    {error && <p role="alert" className="mt-2 text-table text-red-fg">{error}</p>}
    </>
  );
}
