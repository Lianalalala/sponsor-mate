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

const omit = (props: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(props).filter(([k]) => !keys.includes(k)));

function FakeButton(props: Record<string, unknown>) {
  return createElement("button", { type: "button", ...omit(props, ["children", "icon", "variant", "size", "loading"]) }, props.children as ReactNode);
}
function FakeButtonLink(props: Record<string, unknown>) {
  return createElement("a", omit(props, ["children", "icon", "variant", "size"]), props.children as ReactNode);
}
function FakeStatusChip({ status, label }: { status: string; label?: string }) {
  return createElement("span", { "data-status": status }, label ?? status);
}
function FakeBox({ children }: { children?: ReactNode }) {
  return createElement("div", null, children);
}
function FakeIcon() {
  return null;
}

/** components/ui 的最小替身：Button 輸出 <button>，其他元件輸出 <div>，圖示不輸出 */
export const fakeUi = new Proxy({} as Record<string, unknown>, {
  get(_target, key: string) {
    if (key === "__esModule") return true;
    if (key === "cn") return (...parts: unknown[]) => parts.filter(Boolean).join(" ");
    if (key.startsWith("Icon")) return FakeIcon;
    if (key === "Button") return FakeButton;
    if (key === "ButtonLink") return FakeButtonLink;
    if (key === "StatusChip") return FakeStatusChip;
    return FakeBox;
  },
});
