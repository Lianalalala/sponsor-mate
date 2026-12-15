import type { Metadata } from "next";
import { Suspense } from "react";

import { Badge, Card, CardBody, CardHeader, PageBody, PageHeader, Person, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { getDb } from "@/lib/db";
import { ROLE_LABEL } from "@/lib/members";
import { listRoster, readMembersCanSend } from "@/lib/members-page/roster";

import { requireRole } from "../require-role";
import { InviteBox, RemoveButton, SendSwitch } from "./member-controls";
import { PageSkeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "成員與權限", robots: { index: false } };

// 成員與權限（D-020、D-034）：公關長看名單、邀請／移除組員、開關「組員自己審核並寄信」。
async function Members() {
  const user = await requireRole("pr_lead");
  if (!user.clubId) return null;
  const db = getDb();
  const [roster, canSend] = await Promise.all([listRoster(db, user.clubId), readMembersCanSend(db, user.clubId)]);
  const fmt = new Intl.DateTimeFormat("zh-TW", { month: "numeric", day: "numeric", timeZone: "Asia/Taipei" });

  return (
    <>
      <PageHeader title="成員與權限" />
      <PageBody className="space-y-6">
        <section>
          <h2 className="mb-2 text-body font-semibold text-text">
            成員 <span className="font-normal text-text-muted tabular-nums">{roster.length}</span>
          </h2>
          <Table>
            <THead>
              <tr>
                <Th>名字</Th>
                <Th>Email</Th>
                <Th>角色</Th>
                <Th>狀態</Th>
                <Th className="w-0"><span className="sr-only">操作</span></Th>
              </tr>
            </THead>
            <TBody>
              {roster.map((m) => (
                <Tr key={m.email}>
                  <Td>
                    <Person name={m.displayName ?? m.email} sub={[m.title, m.cohort].filter(Boolean).join("・") || undefined} />
                  </Td>
                  <Td className="text-text-muted">{m.email}</Td>
                  <Td>
                    <Badge tone={m.role === "pr_lead" ? "rose" : "gray"}>{ROLE_LABEL[m.role]}</Badge>
                  </Td>
                  <Td>
                    {m.joined ? (
                      <Badge tone="green" dot>已登入過</Badge>
                    ) : (
                      <span className="text-caption text-text-muted tabular-nums">尚未登入・{fmt.format(m.addedAt)} 加入名單</span>
                    )}
                  </Td>
                  <Td className="text-right whitespace-nowrap">{m.role === "member" && <RemoveButton email={m.email} />}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </section>

        <Card>
          <CardHeader title="邀請組員" description="組員用自己的 Google 帳號、用這裡填的 Email 登入就有權限。系統不會寄邀請信，請自己通知他們。" />
          <CardBody>
            <InviteBox />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="組員權限" />
          <CardBody>
            <SendSwitch on={canSend} />
            <p className="mt-3 text-caption text-text-muted">新增廠商目前不開放（12/11 決定）。這裡的權限設定套用到所有組員。</p>
          </CardBody>
        </Card>
      </PageBody>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="table" title="成員與權限" />}>
      <Members />
    </Suspense>
  );
}
