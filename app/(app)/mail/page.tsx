import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getDb } from "@/lib/db";
import { EventError, listEvents } from "@/lib/events/service";
import { loadVendors } from "@/lib/mail-drafts/service";
import { listDrafts } from "@/lib/mail-drafts/store";
import { sendStatusByDraft } from "@/lib/mail-send-store/status";

import { requireRole } from "../require-role";
import MailWorkbench from "./workbench";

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
    return <p role="alert" className="px-8 py-6">{message}</p>;
  }
  const active = events.filter((e) => e.status !== "歷史");
  if (active.length === 0) {
    return (
      <div className="px-4 py-6 sm:px-8">
        <h1 className="text-[22px] font-medium">邀約信</h1>
        <p className="mt-4 text-ink-muted">還沒有活動。先到<Link href="/activities" className="mx-1 text-rose-strong underline-offset-4 hover:underline">活動</Link>建立一個（上傳企劃書），才能寫邀約信。</p>
      </div>
    );
  }
  // 沒指定就選日期最近的活動
  const event = active.find((e) => e.id === requested) ?? [...active].sort((a, b) => b.date.localeCompare(a.date))[0];
  let drafts;
  try {
    drafts = await listDrafts(getDb(), user.clubId, event.id);
  } catch {
    return <p role="alert" className="px-8 py-6">暫時讀不到草稿，請稍後重新整理。</p>;
  }
  const sendStatus = await sendStatusByDraft(getDb(), user.clubId, drafts.map((d) => d.id)).catch(() => new Map());

  return (
    <div className="px-4 py-6 sm:px-8">
      <h1 className="text-[22px] font-medium">邀約信</h1>
      <nav aria-label="選擇活動" className="mt-4 flex flex-wrap gap-2">
        {active.map((e) => (
          <Link key={e.id} href={`/mail?event=${encodeURIComponent(e.id)}`} aria-current={e.id === event.id ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 text-sm ${e.id === event.id ? "border-rose-strong bg-rose-soft font-medium text-rose-strong" : "border-line bg-white text-ink hover:bg-cream"}`}>
            {e.name}
          </Link>
        ))}
      </nav>
      <p className="mt-3 text-sm text-ink-muted">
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
    </div>
  );
}

// 網址參數要在 <Suspense> 裡面讀（cacheComponents 的規定），所以把 searchParams 原樣傳進去
export default function Page(props: PageProps<"/mail">) {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在讀取活動、廠商與草稿…</p>}>
      <Mail searchParams={props.searchParams} />
    </Suspense>
  );
}
