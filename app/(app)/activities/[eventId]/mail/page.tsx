import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getDb } from "@/lib/db";
import { EventError, listEvents } from "@/lib/events/service";
import { loadVendors } from "@/lib/mail-drafts/service";
import { listDrafts } from "@/lib/mail-drafts/store";
import { sendStatusByDraft } from "@/lib/mail-send-store/status";

import { requireRole } from "../../../require-role";
import MailWorkbench from "./workbench";

export const metadata: Metadata = { title: "邀約信", robots: { index: false } };

// 一個活動的邀約信（12/11）：選廠商 → Agent 讀企劃書與廠商資料寫客製草稿 → 逐封檢視、修改、核准。寄出在下一步接上。
async function Mail({ eventId }: { eventId: string }) {
  const user = await requireRole("pr_lead");
  if (!user.clubId) return null;
  const lead = { id: user.id, email: user.email, clubId: user.clubId };
  let loaded;
  try {
    loaded = await Promise.all([listEvents(lead), loadVendors(lead), listDrafts(getDb(), user.clubId, eventId)]);
  } catch (e) {
    const message = e instanceof EventError ? e.message : "暫時讀不到資料，請稍後重新整理。";
    return <p role="alert" className="px-8 py-6">{message}</p>;
  }
  const [events, vendors, drafts] = loaded;
  const sendStatus = await sendStatusByDraft(getDb(), user.clubId, drafts.map((d) => d.id)).catch(() => new Map());
  const event = events.find((e) => e.id === eventId && e.status !== "歷史");
  if (!event) return <p className="px-8 py-6">找不到這個活動。<Link href="/activities" className="underline">回活動列表</Link></p>;
  return (
    <div className="px-4 py-6 sm:px-8">
      <Link href="/activities" className="text-sm text-ink-muted hover:text-ink">← 活動</Link>
      <h1 className="mt-2 text-[22px] font-medium">{event.name}・邀約信</h1>
      <p className="mt-1 text-sm text-ink-muted">
        {event.date}
        {event.deadline && `・招商截止 ${event.deadline}`}・附件：企劃書 {event.proposalVersion || "（沒有）"}
      </p>
      <MailWorkbench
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
    </div>
  );
}

export default async function Page(props: PageProps<"/activities/[eventId]/mail">) {
  const { eventId } = await props.params;
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在讀取廠商與草稿…</p>}>
      <Mail eventId={decodeURIComponent(eventId)} />
    </Suspense>
  );
}
