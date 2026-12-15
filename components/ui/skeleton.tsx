import { cn } from "./cn";

/** 載入中的灰色塊 */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block animate-skeleton rounded-control bg-subtle", className)} />;
}

/** 表格骨架：表頭＋N 列 */
export function TableSkeleton({ rows = 8, cols = 4, className }: { rows?: number; cols?: number; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-card border border-border", className)} aria-hidden="true">
      <div className="flex h-9 items-center gap-4 border-b border-border bg-surface px-3">
        {Array.from({ length: cols }, (_, i) => <Skeleton key={i} className="h-3 w-20" />)}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex h-9 items-center gap-4 border-b border-border px-3 last:border-b-0">
          {Array.from({ length: cols }, (_, i) => <Skeleton key={i} className={cn("h-3", i === 0 ? "w-36" : "w-20")} />)}
        </div>
      ))}
    </div>
  );
}

/** 頁面骨架：PageHeader（48px）＋內容。給各 route 的 loading.tsx 用。 */
export function PageSkeleton({ variant = "table", title }: { variant?: "table" | "list" | "chat" | "form"; title?: string }) {
  return (
    <div role="status" aria-label={title ? `正在載入${title}` : "正在載入"}>
      <div className="flex h-12 items-center justify-between border-b border-border px-4 sm:px-6">
        {title ? <span className="text-body font-semibold text-text">{title}</span> : <Skeleton className="h-4 w-24" />}
        <Skeleton className="h-7 w-20" />
      </div>
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
        {variant === "table" && (
          <>
            <div className="mb-3 flex gap-2">
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-7 w-20" />
            </div>
            <TableSkeleton />
          </>
        )}
        {variant === "list" && (
          <div className="flex flex-col gap-6">
            {[0, 1, 2].map((g) => (
              <div key={g}>
                <Skeleton className="mb-2 h-3 w-28" />
                <div className="rounded-card border border-border">
                  {[0, 1, 2].map((r) => (
                    <div key={r} className="flex h-11 items-center justify-between border-b border-border px-3 last:border-b-0">
                      <Skeleton className="h-3 w-48" />
                      <Skeleton className="h-6 w-16" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {variant === "chat" && (
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 pt-16">
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-24 w-full rounded-card" />
            <div className="flex gap-2">
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-7 w-28" />
            </div>
          </div>
        )}
        {variant === "form" && (
          <div className="flex max-w-2xl flex-col gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-card border border-border p-4">
                <Skeleton className="mb-2 h-4 w-40" />
                <Skeleton className="h-3 w-72" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
