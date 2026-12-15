import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div role="status" aria-label="正在載入" className="flex min-h-screen items-center justify-center bg-surface"><Skeleton className="h-96 w-full max-w-5xl rounded-card" /></div>}>{children}</Suspense>;
}
