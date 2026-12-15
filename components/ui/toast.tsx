"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "./cn";
import { IconAlert, IconCheck, IconClose, IconInfo } from "./icons";

// 右下角的 Toast。可以帶一個動作（例如「復原」），預設 5 秒消失。

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: "success" | "info" | "error";
  action?: { label: string; onClick: () => void };
  /** 毫秒；預設 5000 */
  duration?: number;
}
interface ToastItem extends ToastOptions {
  id: number;
}

const ToastContext = createContext<{ toast: (t: ToastOptions) => number; dismiss: (id: number) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const toast = useCallback((t: ToastOptions) => {
    const id = next.current++;
    setItems((all) => [...all.slice(-2), { ...t, id }]);
    return id;
  }, []);
  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(92vw,360px)] flex-col gap-2">
        {items.map((t) => <ToastView key={t.id} item={t} onDismiss={() => dismiss(t.id)} />)}
      </div>
    </ToastContext.Provider>
  );
}

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, item.duration ?? 5000);
    return () => clearTimeout(timer);
  }, [item.duration, onDismiss]);
  const tone = item.tone ?? "success";
  const Icon = tone === "success" ? IconCheck : tone === "error" ? IconAlert : IconInfo;
  return (
    <div role={tone === "error" ? "alert" : "status"} className="pointer-events-auto flex animate-toast-in items-start gap-2.5 rounded-card border border-border bg-canvas px-3 py-2.5 shadow-popover">
      <span className={cn("mt-0.5", tone === "success" ? "text-green-dot" : tone === "error" ? "text-red-dot" : "text-blue-dot")}><Icon /></span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-text">{item.title}</p>
        {item.description && <p className="mt-0.5 text-table text-text-muted">{item.description}</p>}
      </div>
      {item.action && (
        <button
          type="button"
          onClick={() => {
            item.action!.onClick();
            onDismiss();
          }}
          className="h-6 rounded-control px-2 text-table font-medium text-rose-strong hover:bg-rose-subtle focus-visible:outline-2 focus-visible:outline-rose"
        >
          {item.action.label}
        </button>
      )}
      <button type="button" onClick={onDismiss} aria-label="關閉通知" className="rounded-control p-0.5 text-text-faint hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
        <IconClose size={14} />
      </button>
    </div>
  );
}

/** 在 client component 裡跳 Toast。沒有 Provider 時不做事（不會壞）。 */
export function useToast() {
  const ctx = useContext(ToastContext);
  return ctx ?? { toast: () => 0, dismiss: () => {} };
}
