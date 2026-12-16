"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// 全站換頁進度條（F3）：頁面最上方一條細的玫瑰色線，換頁時出現，下一頁準備好就跑完消失。
// 常見 SaaS 的做法；不裝新套件，顏色只用 M1 的 token（bg-rose）。
//
// 什麼時候開始：
// - 點站內連結（<Link>／<a>）：在 document 上聽 click，同網站、不同網址、一般左鍵才算。
// - 程式換頁（router.push／replace）或送出表單：呼叫 startRouteProgress()。
// - 頁面骨架（PageSkeleton、onboarding 骨架）出現：一定是有東西還在載入（RouteLoadingMark）。
// 什麼時候結束：網址（pathname＋search）已經換了，而且畫面上沒有骨架。
//
// 12/16 G3 修正「有時候沒出現」：Next 16 會先預載頁面外框，點連結後網址幾乎立刻就換，
// 但內容還在骨架狀態、資料還在讀；以前只看網址，進度條一開始就收掉、看不到。
// 現在要等骨架也消失才算完成。真的瞬間完成的換頁（SHOW_DELAY_MS 內）不顯示，避免一閃而過。
// 萬一沒換成（被取消、同一頁）而且沒有骨架，最多 10 秒自動收掉。

const startListeners = new Set<() => void>();
const skeletonListeners = new Set<() => void>();
/** 網址換了、保險時間到了：重新檢查能不能跑完 */
const urlListeners = new Set<() => void>();
/** 目前畫面上有幾個頁面骨架 */
let skeletons = 0;

/** 手動開始進度條：router.push／replace、送出會整頁跳轉的表單前呼叫 */
export function startRouteProgress() {
  for (const listener of startListeners) listener();
}

/**
 * 放在頁面骨架裡（不畫任何東西）：骨架還在畫面上，進度條就不會跑完。
 * PageSkeleton、OnboardingSkeleton 已經內建，不用另外加。
 */
export function RouteLoadingMark() {
  useEffect(() => {
    skeletons += 1;
    for (const listener of skeletonListeners) listener();
    return () => {
      skeletons -= 1;
      for (const listener of skeletonListeners) listener();
    };
  }, []);
  return null;
}

const SAFETY_MS = 10_000;
/** 超過這個時間還沒好才顯示進度條；預載好、瞬間換頁的不顯示 */
const SHOW_DELAY_MS = 120;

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

/** armed：已開始、還在等 SHOW_DELAY_MS（看不到）；loading：顯示中；done：跑完淡出 */
type Phase = "idle" | "armed" | "loading" | "done";

export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const url = `${pathname}?${search}`;
  const [phase, setPhase] = useState<Phase>("idle");
  /** 目前網址（給事件處理用，不用等 render） */
  const urlRef = useRef(url);
  /** 開始換頁時的網址；網址換掉之後是 null（不用再等網址） */
  const waitingFrom = useRef<string | null>(null);

  useEffect(() => {
    const begin = () => setPhase((p) => (p === "loading" ? p : "armed"));
    const tryFinish = () => {
      if (waitingFrom.current !== null || skeletons > 0) return;
      setPhase((p) => (p === "loading" ? "done" : p === "armed" ? "idle" : p));
    };
    const onStart = () => {
      waitingFrom.current = urlRef.current;
      begin();
    };
    const onSkeleton = () => {
      if (skeletons > 0) begin();
      else tryFinish();
    };
    const onClick = (event: MouseEvent) => {
      if (isInternalNavigation(event)) onStart();
    };
    const onUrl = () => tryFinish();
    startListeners.add(onStart);
    skeletonListeners.add(onSkeleton);
    urlListeners.add(onUrl);
    document.addEventListener("click", onClick, true);
    // 第一次載入時骨架可能比這個 effect 早掛上
    if (skeletons > 0) begin();
    return () => {
      startListeners.delete(onStart);
      skeletonListeners.delete(onSkeleton);
      urlListeners.delete(onUrl);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  // 網址變了：不用再等網址，剩下看骨架（effect 裡用 setTimeout 改狀態，不在 render 時改；也讓新頁的骨架先掛上）
  useEffect(() => {
    urlRef.current = url;
    const t = setTimeout(() => {
      if (waitingFrom.current !== null && waitingFrom.current !== url) waitingFrom.current = null;
      for (const listener of urlListeners) listener();
    }, 0);
    return () => clearTimeout(t);
  }, [url]);

  // 超過 SHOW_DELAY_MS 還沒好才顯示
  useEffect(() => {
    if (phase !== "armed") return;
    const t = setTimeout(() => setPhase((p) => (p === "armed" ? "loading" : p)), SHOW_DELAY_MS);
    return () => clearTimeout(t);
  }, [phase]);

  // 保險：沒換成頁（被取消、同一頁）就不再等網址；骨架還在的話等骨架消失
  useEffect(() => {
    if (phase !== "armed" && phase !== "loading") return;
    const t = setTimeout(() => {
      waitingFrom.current = null;
      for (const listener of urlListeners) listener();
    }, SAFETY_MS);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== "done") return;
    const hide = setTimeout(() => setPhase("idle"), 250);
    return () => clearTimeout(hide);
  }, [phase]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5">
      <div
        className={
          phase === "idle" || phase === "armed"
            ? "h-full w-0 bg-rose opacity-0"
            : phase === "loading"
              ? "h-full w-4/5 bg-rose opacity-100 transition-[width] duration-[8s] ease-out"
              : "h-full w-full bg-rose opacity-0 transition-[width,opacity] duration-200 ease-out"
        }
      />
    </div>
  );
}
