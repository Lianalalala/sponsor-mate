"use client";

import { useLinkStatus } from "next/link";

import { cn } from "./cn";

// 跟 button.tsx 的 Spinner 同一個圖形；這裡另外畫一份，避免 button.tsx ↔ 這個檔案互相 import
function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("size-3.5 animate-spin", className)} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

// 連結按下後的載入狀態（F3）。必須放在 <Link> 裡面（Next 的 useLinkStatus 規定）。
// 下一頁還沒準備好（沒預載完、或刻意不預載如 /import）時，pending 會是 true；已預載好的連結會直接換頁、不會出現。
// 一律先畫出來、只切換透明度，避免按下時版面跳動。

/** 蓋在按鈕樣式連結上的轉圈：底色跟按鈕一樣（bg-inherit），內容看不到、也不能再按一次 */
export function LinkPendingOverlay() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute inset-0 flex items-center justify-center rounded-[inherit] bg-inherit transition-opacity",
        pending ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <Spinner />
    </span>
  );
}

/** 一般連結（側邊欄、文字連結）旁的小轉圈，固定佔位 */
export function LinkPendingHint({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span aria-hidden="true" className={cn("inline-flex size-3.5 shrink-0 items-center justify-center transition-opacity", pending ? "opacity-100" : "opacity-0", className)}>
      <Spinner className="size-3" />
    </span>
  );
}
