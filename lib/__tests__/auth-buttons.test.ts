import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import ts from "typescript";
import type { ReactElement } from "react";

function harness(result: { error?: object } | Error) {
  const changes: unknown[] = [], calls: unknown[] = [], navigation: string[] = [];
  const run = async (input?: unknown) => { calls.push(input); if (result instanceof Error) throw result; return result; };
  const compiled = { exports: {} as { SignInButton?: (props: object) => ReactElement; SignOutButton?: (props: object) => ReactElement } };
  const code = ts.transpileModule(readFileSync(new URL("../../app/login/buttons.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const require = createRequire(import.meta.url);
  new Function("require", "module", "exports", code)((name: string) => {
    // F3：換頁包在 startTransition 裡；測試替身直接執行
    if (name === "react") return { useState: (initial: unknown) => [initial, (value: unknown) => changes.push(value)], startTransition: (fn: () => void) => fn() };
    if (name === "next/navigation") return { useRouter: () => ({ replace: (url: string) => navigation.push(url), refresh: () => navigation.push("refresh") }) };
    if (name === "@/lib/auth-client") return { authClient: { signIn: { social: run }, signOut: run } };
    return require(name);
  }, compiled, compiled.exports);
  function click(element: ReactElement) {
    const props = element.props as { children: ReactElement[] };
    const button = props.children.find(child => child && child.type === "button")!;
    return (button.props as { onClick: () => Promise<void> }).onClick();
  }
  return { changes, calls, navigation, click, components: compiled.exports };
}
describe("實際登入按鈕的離線操作（Mock Auth Client，不建立假產品Session）", () => {
  for (const result of [{ error: { message: "offline private response" } }, new Error("offline private response")]) {
    it(`登入${result instanceof Error ? "斷線" : "API拒絕"}時恢復按鈕，不顯示原始回應`, async () => {
      const h = harness(result); await h.click(h.components.SignInButton!({}));
      assert.equal(h.calls.length, 1); assert.ok(h.changes.includes(false));
      assert.ok(h.changes.some(v => typeof v === "string" && v.includes("目前無法開始")));
      assert.ok(!JSON.stringify(h.changes).includes("private"));
    });
  }
  it("登入只使用固定個人Google provider與呼叫端選定的內部導向", async () => {
    const h = harness({}); await h.click(h.components.SignInButton!({ callbackURL: "/start" }));
    assert.deepEqual(h.calls, [{ provider: "google", callbackURL: "/start", errorCallbackURL: "/login?error=1" }]);
  });
  it("登出失敗不假裝成功跳頁；成功才回登入並清除router舊畫面", async () => {
    const failed = harness({ error: { message: "offline private response" } });
    await failed.click(failed.components.SignOutButton!({}));
    assert.deepEqual(failed.navigation, []); assert.ok(failed.changes.includes(false));
    const success = harness({}); await success.click(success.components.SignOutButton!({}));
    assert.deepEqual(success.navigation, ["/login", "refresh"]);
  });
});
