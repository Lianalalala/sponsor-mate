"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { IconLogout, IconUser } from "@/components/ui/icons";
import { startRouteProgress } from "@/components/ui/route-progress";
import { authClient } from "@/lib/auth-client";

// Landing 頁右上角（已登入）的頭像選單：切換帳號、登出。
// 「切換帳號」＝登出後回到登入頁；Google 登入設定了 prompt: select_account，會讓使用者重新選帳號。
// 選單第一列顯示自己的 Email，讓使用者知道目前登入的是哪個帳號。

export function AccountMenu({ name, email }: { name: string; email: string }) {
  const router = useRouter();
  const [error, setError] = useState("");

  async function signOut(next: "/" | "/onboarding") {
    setError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error();
      startRouteProgress();
      startTransition(() => {
        router.replace(next);
        router.refresh();
      });
    } catch {
      setError("登出沒有完成，請稍後再試。");
    }
  }

  return (
    <div className="relative">
      <DropdownMenu
        align="end"
        trigger={(props) => (
          <button
            type="button"
            {...props}
            aria-label="帳號選單"
            className="inline-flex size-8 items-center justify-center rounded-full hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose"
          >
            <Avatar name={name || email} size={28} />
          </button>
        )}
        items={[
          { kind: "label", label: email },
          { label: "切換帳號", icon: <IconUser />, onSelect: () => void signOut("/onboarding") },
          { label: "登出", icon: <IconLogout />, onSelect: () => void signOut("/") },
        ]}
      />
      {error && <p role="alert" className="absolute top-full right-0 mt-1 w-48 text-right text-caption text-red-fg">{error}</p>}
    </div>
  );
}
