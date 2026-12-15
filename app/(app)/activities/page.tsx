import type { Metadata } from "next";
import { Suspense } from "react";

import { ButtonLink, Callout, Card, CardHeader, EmptyState, IconEvent, IconMail, IconPlus, PageBody, PageHeader, SectionLabel } from "@/components/ui";

import { getDb } from "@/lib/db";
import { aggregateEventProgress, type EventProgress } from "@/lib/event-progress/aggregate";
import { loadAssignmentLinks, loadSentLinks } from "@/lib/event-progress/db";
import { loadVendors } from "@/lib/mail-drafts/service";
import { EventError, listEvents, type EventRow } from "@/lib/events/service";

import { requireRole } from "../require-role";
import { CreateEventForm, EditEvent, StatusSelect } from "./event-controls";
import { EventProgressBar } from "./event-progress";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "活動", robots: { index: false } };

// 活動（12/11）：列出②的活動、改狀態、建立新活動（上傳企劃書到社團雲端，AI 先整理簡介與合作需求）。
// 建立與改狀態都呼叫 lib/events/service.ts；之後 Agent 也用同一份（D-034）。
async function Activities() {
  const user = await requireRole("pr_lead");
  if (!user.clubId) return null;
  let events: EventRow[] = [];
  let error = "";
  try {
    events = await listEvents({ id: user.id, email: user.email, clubId: user.clubId });
  } catch (e) {
    error = e instanceof EventError ? e.message : "暫時讀不到活動，請稍後重新整理。";
  }
  const current = events.filter((e) => e.status !== "歷史");
  const progress = await loadProgress({ id: user.id, email: user.email, clubId: user.clubId }, current.map((e) => e.id));
  const past = events.filter((e) => e.status === "歷史");

  return (
    <>
    <PageHeader
      title="活動"
      actions={<ButtonLink href="#create-event" variant="primary" size="sm" icon={<IconPlus />}>建立活動</ButtonLink>}
    />
    <PageBody>
      {error && <Callout tone="error" className="mb-4">{error}</Callout>}

      <section>
        <h2 className="text-heading font-semibold text-text tabular-nums">這學期的活動（{current.length}）</h2>
        {current.length === 0 ? (
          <Card className="mt-2">
            <EmptyState icon={<IconEvent />} title="還沒有活動" description="在下面上傳企劃書，建立第一個活動。" />
          </Card>
        ) : (
          <ul className="mt-2 divide-y divide-border rounded-card border border-border bg-canvas">
            {current.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-surface">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium text-text">{event.name}</p>
                  <p className="text-table text-text-muted tabular-nums">
                    {event.date}
                    {event.deadline && `・招商截止 ${event.deadline}`}
                    {event.proposalLink && (
                      <>
                        ・
                        <a href={event.proposalLink} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-text hover:underline">
                          企劃書 {event.proposalVersion}
                        </a>
                      </>
                    )}
                  </p>
                  <EventProgressBar progress={progress.get(event.id)} />
                </div>
                <ButtonLink href={`/mail?event=${encodeURIComponent(event.id)}`} size="sm" icon={<IconMail />}>
                  邀約信
                </ButtonLink>
                <StatusSelect eventId={event.id} status={event.status} />
                <EditEvent
                  event={{ id: event.id, name: event.name, date: event.date, deadline: event.deadline, summary: event.summary, needs: event.needs, proposalVersion: event.proposalVersion }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card id="create-event" className="mt-6 scroll-mt-16">
        <CardHeader title="建立新活動" description="上傳企劃書，AI 會先整理活動資料，你只要確認。" />
        <CreateEventForm />
      </Card>

      {past.length > 0 && (
        <section className="mt-6">
          <SectionLabel className="tabular-nums">過去活動（{past.length}）</SectionLabel>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {past.map((event) => (
              <li key={event.id} className="rounded-control border border-border bg-surface px-2 py-0.5 text-table text-text-muted">{event.name}</li>
            ))}
          </ul>
        </section>
      )}
    </PageBody>
    </>
  );
}

/**
 * 招商進度（M12）：目前讀得到「已寄出」；分配資料（B 線 vendor_assignment）在 M13 合併後補進 assignments。
 * 讀取失敗就不顯示進度條，不影響活動列表。
 */
// 未分配＝廠商名單裡沒要求停止聯絡的廠商（每個進行中的活動都算候選）；已分配／已寄出來自 Neon。
// 任何一份讀不到就少算那一份，讀不到全部就不顯示進度條（不擋活動列表）。
async function loadProgress(lead: { id: string; email: string; clubId: string }, eventIds: string[]): Promise<Map<string, EventProgress>> {
  if (eventIds.length === 0) return new Map();
  const db = getDb();
  const [sent, assignments, vendors] = await Promise.all([
    loadSentLinks(db, lead.clubId).catch(() => null),
    loadAssignmentLinks(db, lead.clubId).catch(() => null),
    loadVendors(lead).catch(() => null),
  ]);
  if (!sent && !assignments && !vendors) return new Map();
  const candidates = (vendors ?? []).filter((v) => !v.stopContact).flatMap((v) => eventIds.map((eventId) => ({ eventId, vendorId: v.id })));
  return new Map(aggregateEventProgress({ eventIds, candidates, assignments: assignments ?? [], sent: sent ?? [] }).map((p) => [p.eventId, p]));
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="table" title="活動" />}>
      <Activities />
    </Suspense>
  );
}
