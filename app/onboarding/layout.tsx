import { Suspense, type ReactNode } from "react";

import { OnboardingSkeleton } from "@/components/onboarding/skeleton";

export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<OnboardingSkeleton />}>{children}</Suspense>;
}
