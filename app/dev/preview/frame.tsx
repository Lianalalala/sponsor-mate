import type { ReactNode } from "react";

import { cn, PageHeader } from "@/components/ui";

// 預覽頁的版面零件：每個區塊一個 <section id>（截圖用 #id 定位），裡面放一個或多個「畫面」框。

export const SECTIONS = [
  { id: "home", label: "首頁" },
  { id: "import", label: "匯入" },
  { id: "events", label: "建立活動" },
  { id: "vendors", label: "廠商" },
  { id: "assignment", label: "分配確認卡" },
  { id: "tasks", label: "待辦" },
  { id: "mail", label: "信件卡片" },
  { id: "members", label: "成員權限" },
  { id: "danger", label: "危險區域" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

export function AnchorNav() {
  return (
    <nav aria-label="預覽區塊" data-preview-allow className="sticky top-0 z-30 flex h-12 items-center gap-1 overflow-x-auto border-b border-border bg-canvas px-4 sm:px-6">
      <span className="mr-2 shrink-0 text-body font-semibold text-text">畫面預覽</span>
      {SECTIONS.map((s) => (
        <a key={s.id} href={`#${s.id}`} className="inline-flex h-7 shrink-0 items-center rounded-control px-2 text-table text-text-muted hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
          {s.label}
        </a>
      ))}
    </nav>
  );
}

export function PreviewSection({ id, title, description, children }: { id: SectionId; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-12 border-b border-border px-4 py-8 sm:px-6">
      <h2 id={`${id}-title`} className="text-display font-semibold text-text">{title}</h2>
      {description && <p className="mt-1 text-body text-text-muted">{description}</p>}
      <div className="mt-5 flex flex-col gap-6">{children}</div>
    </section>
  );
}

/**
 * 一個「畫面」：小標＋細框，裡面通常是 PageHeader＋內容。
 * overflow-hidden 讓 PageHeader 的 sticky 只在框內作用；transform-gpu 讓框內 fixed 的元素（批次操作列）定位在框裡。
 */
export function Screen({ label, title, icon, actions, children, className, bodyClassName }: {
  label?: string;
  title?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <figure className={cn("flex min-w-0 flex-col gap-2", className)}>
      {label && <figcaption className="text-caption font-medium text-text-faint">{label}</figcaption>}
      <div className="relative transform-gpu overflow-hidden rounded-card border border-border bg-canvas">
        {title && <PageHeader title={title} icon={icon} actions={actions} />}
        <div className={cn("px-4 py-5 sm:px-6", bodyClassName)}>{children}</div>
      </div>
    </figure>
  );
}
