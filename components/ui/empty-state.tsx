import type { ReactNode } from "react";

import { cn } from "./cn";

/** 空狀態：圖示＋標題＋一句說明＋一個按鈕 */
export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && (
        <span className="mb-3 flex size-10 items-center justify-center rounded-card border border-border bg-surface text-text-muted" aria-hidden="true">
          {icon}
        </span>
      )}
      <p className="text-body font-semibold text-text">{title}</p>
      {description && <p className="mt-1 max-w-sm text-table text-text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
