import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

import { cn } from "./cn";
import { IconChevronDown } from "./icons";

// 表單欄位：高 32px、6px 圓角、1px 邊框、focus 時玫瑰色外框。

export const controlClass =
  "block w-full rounded-control border border-border-strong bg-canvas text-body text-text placeholder:text-text-faint " +
  "focus:border-rose focus:outline-none focus:ring-2 focus:ring-rose-soft " +
  "disabled:cursor-not-allowed disabled:bg-subtle disabled:text-text-muted aria-invalid:border-red-dot";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(controlClass, "h-8 px-2.5", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(controlClass, "min-h-20 px-2.5 py-1.5 leading-relaxed", className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <span className={cn("relative block", className)}>
      <select ref={ref} className={cn(controlClass, "h-8 appearance-none pr-8 pl-2.5")} {...rest}>
        {children}
      </select>
      <IconChevronDown className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-text-faint" />
    </span>
  );
});

/** 標籤＋欄位＋說明／錯誤。children 是欄位本身；用 render prop 拿 id 綁 label。 */
export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-table font-medium text-text">
        {label}
        {required && <span className="ml-0.5 text-red-fg" aria-hidden="true">*</span>}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {error ? (
        <p id={`${id}-error`} className="text-caption text-red-fg">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-caption text-text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function Label({ htmlFor, children, className }: { htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn("text-table font-medium text-text", className)}>
      {children}
    </label>
  );
}
