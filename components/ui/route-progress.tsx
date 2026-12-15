"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// 全站換頁進度條（F3）：頁面最上方一條細的玫瑰色線，換頁時出現，下一頁準備好就跑完消失。
// 常見 SaaS 的做法；不裝新套件，顏色只用 M1 的 token（bg-rose）。
//
// 什麼時候開始：
// - 點站內連結（<Link>／<a>）：在 document 上聽 click，同網站、不同網址、一般左鍵才算。
// - 程式換頁（router.push／replace）或送出表單：呼叫 startRouteProgress()。
// 什麼時候結束：網址（pathname＋search）改變；萬一沒換成（被取消、同一頁）最多 10 秒自動收掉。

type Listener = () => void;
const listeners = new Set<Listener>();

/** 手動開始進度條：router.push／replace、送出會整頁跳轉的表單前呼叫 */
export function startRouteProgress() {
  for (const listener of listeners) listener();
}

const SAFETY_MS = 10_000;

function isInternalNavigation(event: MouseEvent): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement)) return false;
  if (anchor.target && anchor.target !== "_self") return false;
  if (anchor.hasAttribute("download")) return false;
  const to = new URL(anchor.href, window.location.href);
  if (to.origin !== window.location.origin) return false;
  // 只改 #hash 不算換頁
  return to.pathname !== window.location.pathname || to.search !== window.location.search;
}

export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [phase, setPhase] = useState<"idle" | "loading" | "done">("idle");
  const safety = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const start = () => {
      setPhase("loading");
      if (safety.current) clearTimeout(safety.current);
      safety.current = setTimeout(() => setPhase("done"), SAFETY_MS);
    };
    const onClick = (event: MouseEvent) => {
      if (isInternalNavigation(event)) start();
    };
    listeners.add(start);
    document.addEventListener("click", onClick, true);
    return () => {
      listeners.delete(start);
      document.removeEventListener("click", onClick, true);
      if (safety.current) clearTimeout(safety.current);
    };
  }, []);

  // 網址變了＝下一頁已經換上：跑完並淡出（effect 裡用 setTimeout 改狀態，不在 render 時改）
  useEffect(() => {
    const finish = setTimeout(() => setPhase((p) => (p === "loading" ? "done" : p)), 0);
    return () => clearTimeout(finish);
  }, [pathname, search]);

  useEffect(() => {
    if (phase !== "done") return;
    if (safety.current) clearTimeout(safety.current);
    const hide = setTimeout(() => setPhase("idle"), 250);
    return () => clearTimeout(hide);
  }, [phase]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5">
      <div
        className={
          phase === "idle"
            ? "h-full w-0 bg-rose opacity-0"
            : phase === "loading"
              ? "h-full w-4/5 bg-rose opacity-100 transition-[width] duration-[8s] ease-out"
              : "h-full w-full bg-rose opacity-0 transition-[width,opacity] duration-200 ease-out"
        }
      />
    </div>
  );
}
