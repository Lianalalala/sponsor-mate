"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { Button } from "./button";
import { cn } from "./cn";
import { Input } from "./field";
import { IconClose } from "./icons";

// 用原生 <dialog>：showModal 自帶焦點鎖定、Esc 關閉、背景遮罩。

function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const handle = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener("cancel", handle);
    return () => d.removeEventListener("cancel", handle);
  }, [onClose]);
  return ref;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useDialog(open, onClose);
  const id = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      className={cn("m-auto w-[min(92vw,440px)] rounded-card border-0 bg-canvas p-0 text-text shadow-dialog", className)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-4 px-5 pt-4">
            <div>
              <h2 id={`${id}-title`} className="text-heading font-semibold">{title}</h2>
              {description && <div className="mt-1 text-body text-text-muted">{description}</div>}
            </div>
            <button type="button" onClick={onClose} aria-label="關閉" className="-mr-1.5 rounded-control p-1 text-text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
              <IconClose />
            </button>
          </div>
          {children && <div className="px-5 pt-3">{children}</div>}
          {footer && <div className="mt-4 flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
          {!footer && <div className="pb-4" />}
        </div>
      )}
    </dialog>
  );
}

/**
 * 確認對話框。confirmText 有值時，要輸入一模一樣的字（例如社團名稱）才能按確認。
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "確認",
  cancelLabel = "取消",
  danger,
  confirmText,
  confirmTextLabel,
  busy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  confirmText?: string;
  confirmTextLabel?: ReactNode;
  busy?: boolean;
  children?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const ok = !confirmText || typed.trim() === confirmText;
  const close = () => {
    setTyped("");
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={close} disabled={busy}>{cancelLabel}</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={!ok} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      {confirmText && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-table text-text-muted">
            {confirmTextLabel ?? <>請輸入 <span className="font-semibold text-text">{confirmText}</span> 確認</>}
          </label>
          <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
      )}
    </Dialog>
  );
}

/** 右側滑出的詳情面板 */
export function SidePanel({
  open,
  onClose,
  title,
  subtitle,
  actions,
  children,
  width = 420,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  const ref = useDialog(open, onClose);
  const id = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      className="mt-0 mr-0 mb-0 ml-auto h-dvh max-h-dvh w-full max-w-full border-0 border-l border-border bg-canvas p-0 text-text shadow-dialog backdrop:bg-transparent"
      style={{ width: `min(100vw, ${width}px)` }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="flex h-full animate-panel-in flex-col">
          <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
            <div className="min-w-0">
              <h2 id={`${id}-title`} className="truncate text-body font-semibold">{title}</h2>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              <button type="button" onClick={onClose} aria-label="關閉面板" className="rounded-control p-1 text-text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
                <IconClose />
              </button>
            </div>
          </div>
          {subtitle && <div className="border-b border-border px-4 py-2 text-table text-text-muted">{subtitle}</div>}
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/** SidePanel 裡的「欄位名：值」列 */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_1fr] gap-3 py-1.5 text-table">
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-text">{children}</dd>
    </div>
  );
}
