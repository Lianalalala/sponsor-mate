import type { ReactNode } from "react";

import BrandLogo from "@/app/components/brand-logo";
import { LEAD_STEPS, stepNumber, type OnboardingStep } from "@/lib/onboarding/steps";

/**
 * onboarding 每一頁共用的外框（版型參考 Attio）：
 * 上方細進度條 → 產品名稱 → 一張卡片，左邊表單、右邊跟著步驟變的預覽。
 */
export default function OnboardingShell({
  step,
  title,
  description,
  back,
  preview,
  children,
}: {
  step?: OnboardingStep;
  title: string;
  description?: ReactNode;
  back?: string;
  preview?: ReactNode;
  children: ReactNode;
}) {
  const current = step && step !== "welcome" ? stepNumber(step) : 0;
  const percent = Math.round((current / LEAD_STEPS.length) * 100);
  return (
    <main className="min-h-screen bg-cream text-ink">
      <div className="h-[3px] bg-line" aria-hidden="true">
        <div className="h-[3px] bg-rose transition-all" style={{ width: `${percent}%` }} />
      </div>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <div className="flex justify-center"><BrandLogo /></div>
        <div className="mt-6 grid overflow-hidden rounded-2xl border border-line bg-white md:grid-cols-[1.1fr_1fr]">
          <section className="px-6 py-8 sm:px-10 sm:py-12">
            {back && (
              <a href={back} className="mb-6 inline-block text-sm text-ink-muted hover:text-ink" aria-label="上一步">
                ← 上一步
              </a>
            )}
            {current > 0 && (
              <p className="text-xs text-ink-muted">
                步驟 {current}／{LEAD_STEPS.length}
              </p>
            )}
            <h1 className="mt-1 text-2xl font-medium">{title}</h1>
            {description && <div className="mt-3 leading-relaxed text-ink-muted">{description}</div>}
            <div className="mt-8">{children}</div>
          </section>
          <aside className="hidden items-center justify-center bg-sand p-8 md:flex" aria-hidden="true">
            {preview}
          </aside>
        </div>
      </div>
    </main>
  );
}

export const ui = {
  primary:
    "w-full rounded-lg bg-rose-strong px-5 py-3 text-center font-medium text-white hover:bg-rose-hover disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-strong",
  secondary:
    "w-full rounded-lg border border-line-strong bg-white px-5 py-3 text-center font-medium text-ink hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-strong",
  quiet: "block w-full py-2 text-center text-sm text-ink-muted hover:text-ink",
  label: "block text-sm text-ink",
  input:
    "mt-1 block w-full rounded-lg border border-line-strong bg-field px-3 py-2.5 text-ink placeholder:text-ink-faint focus:border-rose focus:outline-none",
  card: "w-full max-w-sm rounded-xl border border-line bg-white p-5",
  bar: "h-2 rounded bg-[#F3E4D3]",
};

export function Notice({ kind, message }: { kind: "success" | "info" | "error"; message: string }) {
  const color = {
    success: "border-[#2E7D32] bg-[#EEF6EE]",
    info: "border-[#B26A00] bg-[#FFF4E0]",
    error: "border-[#B3261E] bg-[#FBECEA]",
  }[kind];
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`mb-6 border-l-4 px-4 py-3 text-sm ${color}`}>
      {message}
    </p>
  );
}

export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const initial = [...(name.trim() || "?")][0].toUpperCase();
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-rose font-medium text-white"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {initial}
    </div>
  );
}
