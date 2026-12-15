import type { ReactNode } from "react";

import { cn } from "./cn";

/** 快捷鍵標示 */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn("inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-border bg-canvas px-1 font-sans text-caption text-text-faint", className)}>
      {children}
    </kbd>
  );
}
