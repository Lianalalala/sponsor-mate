// 測試用：把 app／components 的 .tsx 轉譯成 CommonJS 後離線 SSR（Node 的 TypeScript runner 不處理 JSX）。
// 只提供測試指定的模組；其他模組照一般 require 載入。

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement, type ReactNode } from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);

export function loadTsx<T = Record<string, unknown>>(fileUrl: URL, modules: Record<string, unknown>): T {
  const output = ts.transpileModule(readFileSync(fileUrl, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} as T };
  new Function("require", "module", "exports", output)((name: string) => {
    if (name in modules) return modules[name];
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}

/** next/link 的替身：輸出一般的 <a> */
export const fakeLink = {
  __esModule: true,
  default: ({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) => {
    void _prefetch;
    return createElement("a", props, children as ReactNode);
  },
};

/** components/ui 的最小替身：Button 輸出 <button>，其他元件輸出 <div>／<span>，圖示不輸出 */
export const fakeUi = new Proxy({} as Record<string, unknown>, {
  get(_target, key: string) {
    if (key === "__esModule") return true;
    if (key === "cn") return (...parts: unknown[]) => parts.filter(Boolean).join(" ");
    if (key.startsWith("Icon")) return () => null;
    if (key === "Button") return ({ children, icon: _icon, variant: _v, size: _s, loading: _l, ...props }: Record<string, unknown>) =>
      createElement("button", { type: "button", ...props }, children as ReactNode);
    if (key === "ButtonLink") return ({ children, icon: _icon, variant: _v, size: _s, ...props }: Record<string, unknown>) =>
      createElement("a", props, children as ReactNode);
    if (key === "StatusChip") return ({ status, label }: { status: string; label?: string }) =>
      createElement("span", { "data-status": status }, label ?? status);
    return ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  },
});
