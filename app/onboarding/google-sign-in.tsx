"use client";

import { SignInButton, SignOutButton } from "@/app/login/buttons";

export function GoogleSignIn() {
  return <SignInButton callbackURL="/start" />;
}

/** 換一個 Google 帳號：先登出，回到同一頁會出現「使用 Google 帳號登入」 */
export function SwitchAccount() {
  return <SignOutButton label="換一個帳號" />;
}
