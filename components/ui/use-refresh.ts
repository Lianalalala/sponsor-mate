"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";

/**
 * 重新讀伺服器資料（router.refresh），回傳的 Promise 等新畫面換上才 resolve（12/16 G3）。
 * 用途：寫入成功後，先等列表更新好，再跟成功訊息一起出現，不會先跳訊息、過一下列表才變。
 * router.refresh() 本身不回傳 Promise；包在 transition 裡，isPending 從 true 變回 false 時就是新畫面已經換上。
 */
export function useRefreshAndWait(): () => Promise<void> {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const waiting = useRef<Array<() => void>>([]);

  useEffect(() => {
    if (isPending || waiting.current.length === 0) return;
    const resolvers = waiting.current;
    waiting.current = [];
    for (const resolve of resolvers) resolve();
  }, [isPending]);

  return useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        startTransition(() => router.refresh());
      }),
    [router],
  );
}
