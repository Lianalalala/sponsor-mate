import BrandLogo from "@/app/components/brand-logo";
import { RouteLoadingMark } from "@/components/ui/route-progress";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * onboarding 的骨架畫面（F3）：版型跟 OnboardingShell 一模一樣（上方細進度條、置中 logo、
 * 左邊表單卡片、右邊預覽區），換頁或 /start 判斷下一步時顯示，不會閃出 Landing 或空白頁。
 * 尺寸對齊 shell：卡片 md:min-h-150、左欄 max-w-sm、右側預覽的縮小 App 在 top-16 left-10。
 */
export function OnboardingSkeleton({ label = "正在載入下一步" }: { label?: string }) {
  return (
    <main role="status" aria-label={label} className="min-h-screen bg-surface text-text">
      {/* 骨架還在，換頁進度條就不跑完（12/16 G3） */}
      <RouteLoadingMark />
      <div className="h-0.5 bg-subtle" aria-hidden="true" />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
        <div className="flex justify-center"><BrandLogo /></div>
        <div className="mt-6 grid overflow-hidden rounded-card border border-border bg-canvas md:min-h-150 md:grid-cols-2">
          <section className="flex flex-col justify-center px-6 py-10 sm:px-12" aria-hidden="true">
            <div className="w-full max-w-sm">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="mt-6 h-7 w-48" />
              <Skeleton className="mt-3 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-4/5" />
              <div className="mt-6 space-y-4">
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-8 w-full" />
                </div>
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-8 w-full" />
                </div>
                <Skeleton className="h-8 w-full" />
              </div>
            </div>
          </section>
          <aside className="relative hidden overflow-hidden border-l border-border bg-surface md:block" aria-hidden="true">
            <div className="absolute top-16 left-10 h-135 w-140 rounded-card border border-border bg-canvas">
              <div className="flex h-full">
                <div className="w-36 shrink-0 space-y-2 border-r border-border bg-surface p-3">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-3 w-14" />
                </div>
                <div className="flex-1 space-y-2 p-3">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-40 w-full rounded-control" />
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
