import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";

import { cn } from "./cn";

// Attio 式表格：固定表頭、列高 36px、13px 字、列 hover、細線。
// 勾選與批次操作：列首放 <Checkbox>，選取狀態由頁面管理（useSelection），
// 有選取時在底部放 <BulkActionBar>。

export function Table({ children, className, maxHeight }: { children: ReactNode; className?: string; maxHeight?: string }) {
  return (
    <div className={cn("overflow-auto rounded-card border border-border bg-canvas", className)} style={maxHeight ? { maxHeight } : undefined}>
      <table className="w-full border-separate border-spacing-0 text-table">{children}</table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead className="sticky top-0 z-10 bg-surface">{children}</thead>;
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>;
}

export function Tr({ className, selected, interactive, ...rest }: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean; interactive?: boolean }) {
  return (
    <tr
      aria-selected={selected || undefined}
      className={cn("group/row", interactive && "cursor-pointer", selected ? "bg-rose-subtle" : "hover:bg-surface", className)}
      {...rest}
    />
  );
}

export function Th({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={cn("h-9 border-b border-border px-3 text-left text-caption font-medium whitespace-nowrap text-text-muted first:pl-3", className)}
      {...rest}
    />
  );
}

export function Td({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("h-9 border-b border-border px-3 align-middle text-text group-last/row:border-b-0", className)} {...rest} />;
}

/** 勾選欄（窄） */
export const checkCellClass = "w-9 pr-0 pl-3";

/** 選取後從底部浮出的批次操作列 */
export function BulkActionBar({ count, children, onClear, className }: { count: number; children: ReactNode; onClear: () => void; className?: string }) {
  if (count === 0) return null;
  return (
    <div
      role="toolbar"
      aria-label="批次操作"
      className={cn(
        "fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 animate-toast-in items-center gap-3 rounded-card border border-border bg-canvas py-1.5 pr-1.5 pl-3 text-body shadow-dialog",
        className,
      )}
    >
      <span className="font-medium tabular-nums text-text">已選 {count} 家</span>
      <span aria-hidden="true" className="h-4 w-px bg-border" />
      {children}
      <button type="button" onClick={onClear} className="h-7 rounded-control px-2 text-table text-text-muted hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
        取消
      </button>
    </div>
  );
}
