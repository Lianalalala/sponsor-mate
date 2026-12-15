"use client";

import { createContext, use, useEffect, useState, type FormHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";

import { Button, type ButtonProps } from "./button";
import { startRouteProgress } from "./route-progress";

// 送出表單後按鈕立刻轉圈並停用（F3）。
// - React 的 form action（server action）：SubmitButton 用 useFormStatus 就知道正在送出。
// - 一般 HTML 表單（method="post" action="/api/..."，送出後由伺服器 303 轉址、整頁換掉）：
//   useFormStatus 看不到，改用 NativeForm 記住「已送出」，同時開始頁面最上方的進度條。
//   目前這一頁會留著，直到下一頁回來才換掉；按瀏覽器「上一頁」回來時（bfcache）恢復成可以再按。

const SubmittedContext = createContext(false);

export function NativeForm({ onSubmit, children, ...rest }: FormHTMLAttributes<HTMLFormElement>) {
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setSubmitted(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return (
    <form
      {...rest}
      onSubmit={(event) => {
        onSubmit?.(event);
        if (event.defaultPrevented) return;
        if (submitted) {
          event.preventDefault(); // 已經送出，不重複送
          return;
        }
        setSubmitted(true);
        startRouteProgress();
      }}
    >
      <SubmittedContext value={submitted}>{children}</SubmittedContext>
    </form>
  );
}

/** 送出按鈕：送出中顯示轉圈並停用（NativeForm 或 React form action 都適用） */
export function SubmitButton({ loading, pendingLabel, children, ...rest }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  const submitted = use(SubmittedContext);
  const busy = Boolean(loading || pending || submitted);
  return (
    <Button type="submit" {...rest} loading={busy}>
      {busy && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
