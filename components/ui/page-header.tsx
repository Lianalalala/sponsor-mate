import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "./cn";
import { IconChevronRight } from "./icons";

export interface Crumb {
  label: string;
  href?: string;
}

/**
 * 每一頁頂端的標頭（48px 高、底線）：標題或麵包屑在左、操作按鈕在右。
 * 所有登入後的頁面都用這個，不再各頁自己寫標題。
 */
export function PageHeader({
  title,
  icon,
  crumbs,
  actions,
  className,
}: {
  title: string;
  icon?: ReactNode;
  /** 標題前面的上層路徑 */
  crumbs?: Crumb[];
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-canvas px-4 sm:px-6", className)}>
      <div className="flex min-w-0 items-center gap-1.5 text-body">
        {icon && <span className="text-text-muted">{icon}</span>}
        {crumbs?.map((c) => (
          <span key={c.label} className="flex items-center gap-1.5 text-text-muted">
            {c.href ? <Link href={c.href} className="hover:text-text">{c.label}</Link> : <span>{c.label}</span>}
            <IconChevronRight size={12} className="text-text-faint" />
          </span>
        ))}
        <h1 className="truncate font-semibold text-text">{title}</h1>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/** PageHeader 下面的內容區（統一寬度與留白） */
export function PageBody({ children, className, width = "wide" }: { children: ReactNode; className?: string; width?: "wide" | "narrow" | "full" }) {
  return (
    <div
      className={cn(
        "px-4 py-5 sm:px-6",
        width === "narrow" && "mx-auto max-w-3xl",
        width === "wide" && "mx-auto max-w-6xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** 頁面內的大標題（20px 半粗）＋說明 */
export function PageIntro({ title, description, className }: { title: string; description?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-5", className)}>
      <h2 className="text-display font-semibold text-text">{title}</h2>
      {description && <div className="mt-1 text-body text-text-muted">{description}</div>}
    </div>
  );
}
