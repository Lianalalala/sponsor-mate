"use client";

import { useCallback, type MouseEvent, type ReactNode } from "react";

import { useToast } from "@/components/ui/client";

// 預覽頁的「不寫入」保險：在捕獲階段攔下裡面所有按鈕、選單項目與連結的點擊，
// 事件不會傳到元件自己的 onClick（不會 fetch、不會送出表單、不會換頁），改跳 Toast。
// 只放行純畫面操作：展開／收合（aria-expanded）、下拉選單開關（aria-haspopup）、分頁、篩選 chip、開關、頁內錨點，
// 以及標了 data-preview-allow 的元素。

const ALLOWED_ROLES = new Set(["tab", "radio", "switch"]);

function allowed(el: Element): boolean {
  if (el.closest("[data-preview-allow]")) return true;
  if (el.hasAttribute("aria-expanded") || el.hasAttribute("aria-haspopup")) return true;
  if (ALLOWED_ROLES.has(el.getAttribute("role") ?? "")) return true;
  if (el.tagName === "A" && (el.getAttribute("href") ?? "").startsWith("#")) return true;
  return false;
}

export function usePreviewNotice() {
  const { toast } = useToast();
  return useCallback(
    () => toast({ title: "預覽頁不會寫入", description: "這是示範畫面：按鈕不會送出、寄信、分配或跳轉。", tone: "info", duration: 2500 }),
    [toast],
  );
}

export function PreviewGuard({ children, className }: { children: ReactNode; className?: string }) {
  const notice = usePreviewNotice();
  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    const el = (e.target as Element).closest("a[href], button, [role='menuitem']");
    if (!el || !e.currentTarget.contains(el) || allowed(el)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!(el instanceof HTMLButtonElement && el.disabled)) notice();
  };
  return (
    <div className={className} onClickCapture={onClickCapture} onSubmitCapture={(e) => { e.preventDefault(); e.stopPropagation(); notice(); }}>
      {children}
    </div>
  );
}
