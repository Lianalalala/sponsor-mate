import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "./cn";

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-card border border-border bg-canvas", className)} {...rest} />;
}

/** 卡片標頭：標題＋說明在左，操作在右，底下一條線 */
export function CardHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 border-b border-border px-4 py-3", className)}>
      <div className="min-w-0">
        <h2 className="text-body font-semibold text-text">{title}</h2>
        {description && <div className="mt-0.5 text-table text-text-muted">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-4 py-3", className)} {...rest} />;
}

/** 頁面上的區塊標題（小標 12px 灰） */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-caption font-medium text-text-faint", className)}>{children}</p>;
}

/** 提示列：info／success／warning／error */
export function Callout({ tone = "info", title, children, className, action }: { tone?: "info" | "success" | "warning" | "error"; title?: ReactNode; children?: ReactNode; className?: string; action?: ReactNode }) {
  const map = {
    info: "border-blue-bg bg-blue-bg/50 text-blue-fg",
    success: "border-green-bg bg-green-bg/50 text-green-fg",
    warning: "border-orange-bg bg-orange-bg/50 text-orange-fg",
    error: "border-red-bg bg-red-bg/60 text-red-fg",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-card border px-3 py-2.5 text-table", map, className)}>
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn(title ? "mt-0.5" : undefined, "text-text")}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
