import { Suspense, type ReactNode } from "react";
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p className="p-6" role="status">正在確認社團設定與登入狀態…</p>}>{children}</Suspense>;
}
