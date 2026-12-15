import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ButtonLink, Callout, EmptyState, IconEvent, IconPlus, PageBody, PageHeader, cn } from "@/components/ui";

import { getDb } from "@/lib/db";
import { EventError, listEvents } from "@/lib/events/service";
import { loadVendors } from "@/lib/mail-drafts/service";
import { listDrafts } from "@/lib/mail-drafts/store";
import { sendStatusByDraft } from "@/lib/mail-send-store/status";

import { requireRole } from "../require-role";
import MailWorkbench from "./workbench";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "邀約信", robots: { index: false } };

// 邀約信（12/12 搬到側邊欄）：上面選活動，下面是那個活動的邀約信——選廠商 → Agent 寫客製草稿 → 修改、核准、寄出。
// 原本在「活動 → 某活動 → 邀約信」，舊網址會轉到這裡（?event=活動ID）。
async function Mail({ searchParams }: { searchParams: PageProps<"/mail">["searchParams"] }) {
  const search = await searchParams;
  const requested = typeof search.event === "string" ? search.event : null;
  const user = await requireRole("pr_lead");
  if (!user.clubId) return null;
  const lead = { id: user.id, email: user.email, clubId: user.clubId };
  let events, vendors;
  try {
    [events, vendors] = await Promise.all([listEvents(lead), loadVendors(lead)]);
  } catch (e) {
    const message = e instanceof EventError ? e.message : "暫時讀不到資料，請稍後重新整理。";
    return <><PageHeader title="邀約信" /><PageBody><Callout tone="error">{message}</Callout></PageBody></>;
  }
  const active = events.filter((e) => e.status !== "歷史");
  if (active.length === 0) {
    return (
      <>
        <PageHeader title="邀約信" />
        <PageBody>
          <EmptyState
            icon={<IconEvent />}
            title="還沒有活動"
            description="先到活動頁建立一個（上傳企劃書），才能寫邀約信。"
            action={<ButtonLink href="/activities" variant="primary" size="sm" icon={<IconPlus />}>前往活動頁建立</ButtonLink>}
          />
        </PageBody>
      </>
    );
  }
  // 沒指定就選日期最近的活動
  const event = active.find((e) => e.id === requested) ?? [...active].sort((a, b) => b.date.localeCompare(a.date))[0];
  let drafts;
  try {
    drafts = await listDrafts(getDb(), user.clubId, event.id);
  } catch {
    return <><PageHeader title="邀約信" /><PageBody><Callout tone="error">暫時讀不到草稿，請稍後重新整理。</Callout></PageBody></>;
  }
  const sendStatus = await sendStatusByDraft(getDb(), user.clubId, drafts.map((d) => d.id)).catch(() => new Map());

  return (
    <>
    <PageHeader title="邀約信" />
    <PageBody>
      <nav aria-label="選擇活動" className="flex flex-wrap gap-1.5">
        {active.map((e) => (
          <Link key={e.id} href={`/mail?event=${encodeURIComponent(e.id)}`} aria-current={e.id === event.id ? "page" : undefined}
            className={cn(
              "inline-flex h-7 items-center rounded-control border px-2.5 text-table focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose",
              e.id === event.id ? "border-rose-soft bg-rose-subtle font-medium text-rose-strong" : "border-border bg-canvas text-text-muted hover:bg-hover hover:text-text",
            )}>
            {e.name}
          </Link>
        ))}
      </nav>
      <p className="mt-2 text-table text-text-muted tabular-nums">
        {event.date}
        {event.deadline && `・招商截止 ${event.deadline}`}・附件：企劃書 {event.proposalVersion || "（沒有）"}
      </p>
      <MailWorkbench
        key={event.id}
        eventId={event.id}
        vendors={vendors.map((v) => ({ id: v.id, name: v.name, email: v.email, contactPerson: v.contactPerson, stopContact: v.stopContact }))}
        drafts={drafts.map((d) => ({
          id: d.id,
          vendorId: d.vendorId,
          revision: d.revision,
          approved: d.approved,
          invalidated: d.invalidated,
          to: [...d.draft.to],
          subject: d.draft.subject,
          body: d.draft.body,
          attachments: d.draft.attachments.map((a) => a.version ?? ""),
          sendStatus: sendStatus.get(d.id) ?? null,
        }))}
      />
    </PageBody>
    </>
  );
}

// 網址參數要在 <Suspense> 裡面讀（cacheComponents 的規定），所以把 searchParams 原樣傳進去
export default function Page(props: PageProps<"/mail">) {
  return (
    <Suspense fallback={<PageSkeleton variant="table" title="邀約信" />}>
      <Mail searchParams={props.searchParams} />
    </Suspense>
  );
}
