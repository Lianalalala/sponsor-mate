import { OnboardingSkeleton } from "@/components/onboarding/skeleton";

// F3：onboarding 換頁時先顯示跟 OnboardingShell 同版型的骨架，等下一頁準備好再換上。
export default function Loading() {
  return <OnboardingSkeleton />;
}
