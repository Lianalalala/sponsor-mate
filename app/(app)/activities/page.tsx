import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EventError, listEvents, type EventRow } from "@/lib/events/service";

import { requireRole } from "../require-role";
import { CreateEventForm, EditEvent, StatusSelect } from "./event-controls";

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
  const past = events.filter((e) => e.status === "歷史");

  return (
    <div className="px-4 py-6 sm:px-8">
      <h1 className="text-[22px] font-medium">活動</h1>
      {error && <p role="alert" className="mt-4 rounded-lg bg-[#FBECEA] px-4 py-3 text-sm">{error}</p>}

      <section className="mt-6">
        <h2 className="font-medium">這學期的活動（{current.length}）</h2>
        {current.length === 0 ? (
          <p className="mt-3 text-ink-muted">還沒有活動，在下面建立第一個。</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
            {current.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate">{event.name}</p>
                  <p className="text-sm text-ink-muted">
                    {event.date}
                    {event.deadline && `・招商截止 ${event.deadline}`}
                    {event.proposalLink && (
                      <>
                        ・
                        <a href={event.proposalLink} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
                          企劃書 {event.proposalVersion}
                        </a>
                      </>
                    )}
                  </p>
                </div>
                <Link href={`/activities/${encodeURIComponent(event.id)}/mail`} className="rounded-lg bg-rose-strong px-3 py-1 text-sm font-medium text-white hover:bg-rose-hover">
                  邀約信
                </Link>
                <StatusSelect eventId={event.id} status={event.status} />
                <EditEvent
                  event={{ id: event.id, name: event.name, date: event.date, deadline: event.deadline, summary: event.summary, needs: event.needs, proposalVersion: event.proposalVersion }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="font-medium">建立新活動</h2>
        <CreateEventForm />
      </section>

      {past.length > 0 && (
        <section className="mt-8">
          <h2 className="font-medium text-ink-muted">過去活動（{past.length}）</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {past.map((event) => (
              <li key={event.id} className="rounded-md border border-line bg-white px-2 py-1 text-sm text-ink-muted">{event.name}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在讀取活動…</p>}>
      <Activities />
    </Suspense>
  );
}
