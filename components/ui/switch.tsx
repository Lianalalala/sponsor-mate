"use client";

import { useId, type ReactNode } from "react";

import { cn } from "./cn";

/** 開關（role="switch"）。空白鍵／Enter 切換；有 label 時整列可點。 */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
  description,
  className,
  id: givenId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: ReactNode;
  description?: ReactNode;
  className?: string;
  id?: string;
}) {
  const autoId = useId();
  const id = givenId ?? autoId;
  const button = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={description ? `${id}-desc` : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-rose-strong" : "bg-border-strong",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("inline-block size-4 rounded-full bg-canvas shadow-popover transition-transform", checked ? "translate-x-[18px]" : "translate-x-0.5")}
      />
    </button>
  );
  if (!label) return button;
  return (
    <div className={cn("flex items-start justify-between gap-6", className)}>
      <div className="min-w-0">
        <label htmlFor={id} className="text-body font-medium text-text">{label}</label>
        {description && <div id={`${id}-desc`} className="mt-0.5 text-table text-text-muted">{description}</div>}
      </div>
      <div className="pt-0.5">{button}</div>
    </div>
  );
}
