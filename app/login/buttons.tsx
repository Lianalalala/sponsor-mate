"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { authClient } from "@/lib/auth-client";

const primary =
  "rounded-md bg-[#0F5C73] px-5 py-2.5 font-medium text-white hover:bg-[#0B4A5D] disabled:bg-[#9DB4BC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C73]";
const quiet =
  "rounded-md py-2 text-[#0F5C73] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[#0F5C73]";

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
    {error && <p role="alert" className="mt-3 text-sm">{error}</p>}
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
          router.replace("/login"); router.refresh();
        } catch { setError("登出沒有完成，請稍後再試。"); setBusy(false); }
      }}
    >
      {busy ? "正在登出…" : label}
    </button>
    {error && <p role="alert" className="mt-3 text-sm">{error}</p>}
    </>
  );
}
