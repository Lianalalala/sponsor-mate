import type { Metadata } from "next";
import { Suspense } from "react";

import { getDb } from "@/lib/db";
import { ROLE_LABEL } from "@/lib/members";
import { listRoster, readMembersCanSend } from "@/lib/members-page/roster";

import { requireRole } from "../require-role";
import { InviteBox, RemoveButton, SendSwitch } from "./member-controls";

export const metadata: Metadata = { title: "成員與權限", robots: { index: false } };

// 成員與權限（D-020、D-034）：公關長看名單、邀請／移除組員、開關「組員自己審核並寄信」。
async function Members() {
  const user = await requireRole("pr_lead");
  if (!user.clubId) return null;
  const db = getDb();
  const [roster, canSend] = await Promise.all([listRoster(db, user.clubId), readMembersCanSend(db, user.clubId)]);
  const fmt = new Intl.DateTimeFormat("zh-TW", { month: "numeric", day: "numeric", timeZone: "Asia/Taipei" });

  return (
    <div className="px-4 py-6 sm:px-8">
      <h1 className="text-[22px] font-medium">成員與權限</h1>

      <section className="mt-6">
        <h2 className="font-medium">成員（{roster.length}）</h2>
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
          {roster.map((m) => (
            <li key={m.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate">
                  {m.displayName ?? m.email}
                  {(m.title || m.cohort) && <span className="ml-2 text-sm text-ink-muted">{[m.title, m.cohort].filter(Boolean).join("・")}</span>}
                </p>
                {m.displayName && <p className="truncate text-sm text-ink-muted">{m.email}</p>}
              </div>
              <span className={`rounded px-2 py-0.5 text-xs ${m.role === "pr_lead" ? "bg-rose-strong text-white" : "bg-rose-soft text-rose-strong"}`}>
                {ROLE_LABEL[m.role]}
              </span>
              <span className={`text-xs ${m.joined ? "text-[#1E6B3A]" : "text-ink-muted"}`}>
                {m.joined ? "已登入過" : `尚未登入・${fmt.format(m.addedAt)} 加入名單`}
              </span>
              {m.role === "member" && <RemoveButton email={m.email} />}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="font-medium">邀請組員</h2>
        <p className="mt-1 text-sm text-ink-muted">組員用自己的 Google 帳號、用這裡填的 Email 登入就有權限。系統不會寄邀請信，請自己通知他們。</p>
        <InviteBox />
      </section>

      <section className="mt-8">
        <h2 className="font-medium">組員權限</h2>
        <div className="mt-3 rounded-xl border border-line bg-white px-4 py-4">
          <SendSwitch on={canSend} />
          <p className="mt-3 text-xs text-ink-muted">新增廠商目前不開放（12/11 決定）。個別組員的權限之後再做。</p>
        </div>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-ink-muted">正在讀取成員名單…</p>}>
      <Members />
    </Suspense>
  );
}
