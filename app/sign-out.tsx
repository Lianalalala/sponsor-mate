"use client";

import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";

export function SignOut() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => void authClient.signOut().then(() => router.refresh())}
      className="rounded-lg px-3 py-2 text-sm text-ink-muted hover:text-ink"
    >
      登出
    </button>
  );
}
