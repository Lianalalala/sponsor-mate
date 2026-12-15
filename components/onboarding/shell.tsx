import Link from "next/link";
import type { ReactNode } from "react";

import BrandLogo from "@/app/components/brand-logo";
import { Avatar, Callout, IconArrowLeft, IconHome, IconMail, IconMembers, IconSettings, IconVendor, Skeleton, cn } from "@/components/ui";
import { LEAD_STEPS, stepNumber, type OnboardingStep } from "@/lib/onboarding/steps";

/**
 * onboarding 每一頁共用的外框（版型參考 Attio）：
 * 上方細進度條 → 置中 logo → 一張大卡片，左邊表單、右邊是「完成這一步後 App 會長怎樣」的縮小預覽。
 * 這個檔案不能用 hook：server page 和 client form 都會用到。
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
    <main className="min-h-screen bg-surface text-text">
      <div className="h-0.5 bg-subtle" aria-hidden="true">
        <div className="h-0.5 bg-rose transition-all" style={{ width: `${percent}%` }} />
      </div>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
        <div className="flex justify-center"><BrandLogo /></div>
        <div className="mt-6 grid overflow-hidden rounded-card border border-border bg-canvas md:min-h-150 md:grid-cols-2">
          <section className="flex flex-col justify-center px-6 py-10 sm:px-12">
            <div className="w-full max-w-sm">
              {back && (
                <Link href={back} className="mb-6 inline-flex items-center gap-1 text-table text-text-muted hover:text-text" aria-label="上一步">
                  <IconArrowLeft size={14} />
                  上一步
                </Link>
              )}
              {current > 0 && (
                <p className="text-caption text-text-faint tabular-nums">
                  步驟 {current}／{LEAD_STEPS.length}
                </p>
              )}
              <h1 className="mt-1 text-display font-semibold text-text">{title}</h1>
              {description && <div className="mt-2 text-body text-text-muted">{description}</div>}
              <div className="mt-6">{children}</div>
            </div>
          </section>
          <aside className="relative hidden overflow-hidden border-l border-border bg-surface md:block" aria-hidden="true">
            {preview}
          </aside>
        </div>
      </div>
    </main>
  );
}

/** 表單內的唯讀欄位（Email、社團 Google 帳號） */
export function ReadOnlyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-table font-medium text-text">{label}</p>
      <p className="flex h-8 items-center truncate rounded-control border border-border bg-subtle px-2.5 text-body text-text-muted">{value}</p>
      {hint && <p className="text-caption text-text-muted">{hint}</p>}
    </div>
  );
}

/** 置中、灰色的次要文字按鈕（稍後再做） */
export const quietLink = "flex h-8 w-full items-center justify-center rounded-control text-table text-text-muted hover:bg-hover hover:text-text";

export function Notice({ kind, message }: { kind: "success" | "info" | "error"; message: string }) {
  return <Callout tone={kind} className="mb-5">{message}</Callout>;
}

// ── 右側預覽：縮小版的 App 畫面 ──────────────────────────────

const NAV = [
  { label: "首頁", icon: IconHome },
  { label: "廠商", icon: IconVendor },
  { label: "寄信", icon: IconMail },
  { label: "成員", icon: IconMembers },
  { label: "設定", icon: IconSettings },
] as const;

export type MiniNav = (typeof NAV)[number]["label"];

/**
 * 縮小版 App 外框：左側欄（社團方塊頭像＋名稱＋導覽）、右側內容區。
 * 預設從預覽區左上方內縮擺放，右邊和下面超出卡片（跟 Attio 一樣只露出一部分）。
 */
export function MiniApp({
  club = "示範社團",
  active = "首頁",
  user,
  children,
  overlay,
  overlayClassName,
  className,
}: {
  club?: string;
  active?: MiniNav;
  user?: { name: string; sub?: string };
  children?: ReactNode;
  overlay?: ReactNode;
  /** 浮卡的位置，預設蓋在側邊欄上 */
  overlayClassName?: string;
  className?: string;
}) {
  return (
    <div className={cn("absolute top-16 left-10 h-135 w-140", className)}>
      <div className="flex h-full overflow-hidden rounded-card border border-border bg-canvas shadow-popover">
        <div className="flex w-36 shrink-0 flex-col border-r border-border bg-surface">
          <div className="flex h-10 items-center gap-1.5 border-b border-border px-2.5">
            <Avatar name={club} size={18} shape="square" />
            <span className="truncate text-caption font-semibold text-text">{club}</span>
          </div>
          <div className="flex flex-col gap-0.5 p-1.5">
            {NAV.map(({ label, icon: Icon }) => (
              <div
                key={label}
                className={cn(
                  "flex h-6 items-center gap-1.5 rounded-control px-1.5 text-caption",
                  label === active ? "bg-rose-subtle font-medium text-rose-strong" : "text-text-muted",
                )}
              >
                <Icon size={12} />
                {label}
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-col gap-2 px-3">
            <Skeleton className="h-2 w-16 animate-none" />
            <Skeleton className="h-2 w-20 animate-none" />
            <Skeleton className="h-2 w-12 animate-none" />
          </div>
          {user && (
            <div className="mt-auto flex items-center gap-1.5 border-t border-border px-2.5 py-2">
              <Avatar name={user.name} size={18} />
              <span className="min-w-0">
                <span className="block truncate text-caption font-medium text-text">{user.name}</span>
                {user.sub && <span className="block truncate text-caption text-text-faint">{user.sub}</span>}
              </span>
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-10 shrink-0 items-center border-b border-border px-3 text-caption font-semibold text-text">{active}</div>
          <div className="min-h-0 flex-1 p-3">{children}</div>
        </div>
      </div>
      {overlay && <div className={cn("absolute w-72", overlayClassName ?? "top-28 -left-6")}>{overlay}</div>}
    </div>
  );
}

/** 縮小版表格：表頭文字＋幾列骨架；cells 有值的格子顯示文字 */
export function MiniTable({ columns, rows = 8, cells }: { columns: string[]; rows?: number; cells?: ReactNode[][] }) {
  return (
    <div className="overflow-hidden rounded-control border border-border">
      <div className="flex h-7 items-center gap-3 border-b border-border bg-surface px-2.5">
        {columns.map((c, i) => (
          <span key={c} className={cn("truncate text-caption text-text-muted", i === 0 ? "w-28" : "w-20")}>{c}</span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex h-7 items-center gap-3 border-b border-border px-2.5 last:border-b-0">
          {columns.map((c, i) => {
            const cell = cells?.[r]?.[i];
            return (
              <span key={c} className={cn("flex items-center truncate text-caption text-text", i === 0 ? "w-28" : "w-20")}>
                {cell ?? <Skeleton className={cn("h-2 animate-none", i === 0 ? "w-20" : "w-12")} />}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** 預覽上浮起的小卡片（強調這一步設定的東西） */
export function MiniCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-card border border-rose bg-canvas shadow-dialog">
      <p className="border-b border-border px-3 py-2 text-caption font-semibold text-text">{title}</p>
      <div className="px-3 py-2.5">{children}</div>
    </div>
  );
}
