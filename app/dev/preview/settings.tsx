"use client";

import { useState } from "react";

import {
  Badge, Button, Card, CardBody, CardHeader, IconAlert, IconMembers, IconPlus, IconSettings, IconTrash, Input, Person, Table, TBody, Td, Th, THead, Tr,
} from "@/components/ui";
import { Switch } from "@/components/ui/client";

import { CLUB, LEAD, MEMBERS } from "./data";
import { PreviewSection, Screen } from "./frame";
import { usePreviewNotice } from "./guard";

// 成員與權限（M11）、設定頁危險區域（M11）。
// 真正的 SendSwitch／DangerZone 會呼叫 server action 寫入或刪除，這裡照 member-controls.tsx、danger-zone.tsx 的樣式畫靜態版本：
// 開關只改畫面＋跳「預覽頁不會寫入」；刪除按鈕被 PreviewGuard 擋下，不會打開確認框。

const SEND_COPY = {
  on: "開：組員寫好信可以直接寄出（每封仍要組員逐封確認，並通過寄前檢核）。",
  off: "關：組員寫好信要送公關長審核，核准後才寄出。",
};

const CLEARED = ["社團資料與組員權限設定", "成員名單與每位成員的個人資料", "社團 Google 帳號的連接（會向 Google 撤銷授權）", "邀約信草稿、審核紀錄、寄信紀錄", "匯入批次、建表作業、廠商分配紀錄"];

export function MembersSection() {
  const notice = usePreviewNotice();
  const [canSend, setCanSend] = useState(false);
  return (
    <PreviewSection id="members" title="成員與權限" description="「組員可自行寄信」改成 Switch 開關；正式頁切換時會先跳確認，成功後 Toast。">
      <Screen title="成員與權限" icon={<IconMembers />} bodyClassName="space-y-6">
        <section>
          <h3 className="mb-2 text-body font-semibold text-text">成員 <span className="font-normal text-text-muted tabular-nums">{MEMBERS.length}</span></h3>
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
              {MEMBERS.map((m, i) => (
                <Tr key={m.email}>
                  <Td><Person name={m.name} sub={m.role === "pr_lead" ? "公關長・第 12 屆" : "第 13 屆"} /></Td>
                  <Td className="text-text-muted">{m.email}</Td>
                  <Td><Badge tone={m.role === "pr_lead" ? "rose" : "gray"}>{m.role === "pr_lead" ? "公關長" : "組員"}</Badge></Td>
                  <Td>{i < 2 ? <Badge tone="green" dot>已登入過</Badge> : <span className="text-caption text-text-muted tabular-nums">尚未登入・12/14 加入名單</span>}</Td>
                  <Td className="text-right whitespace-nowrap">{m.role === "member" && <Button variant="ghost" size="sm">移除</Button>}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </section>

        <Card>
          <CardHeader title="邀請組員" description="組員用自己的 Google 帳號、用這裡填的 Email 登入就有權限。系統不會寄邀請信，請自己通知他們。" />
          <CardBody className="space-y-2">
            <Input readOnly type="email" placeholder="member@gmail.com" aria-label="組員 Email 1" />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="ghost" size="sm" icon={<IconPlus size={14} />}>再加一位</Button>
              <Button variant="primary" size="sm" className="ml-auto">加入名單</Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="組員權限" />
          <CardBody>
            <Switch
              checked={canSend}
              label="組員可自行寄信"
              description={canSend ? SEND_COPY.on : SEND_COPY.off}
              onChange={(next) => { setCanSend(next); notice(); }}
            />
            <div aria-disabled="true" className="mt-4 border-t border-border pt-4">
              <Switch
                checked={false}
                disabled
                onChange={() => {}}
                label={<span className="inline-flex items-center gap-2">組員可以新增廠商<Badge tone="gray">即將推出</Badge></span>}
                description="之後開放組員自己把新廠商加進廠商名單。"
              />
            </div>
          </CardBody>
        </Card>
      </Screen>
    </PreviewSection>
  );
}

function DangerRow({ title, description, action }: { title: string; description: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-red-bg px-4 py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-body font-medium text-text">{title}</p>
        <p className="mt-0.5 text-table text-text-muted">{description}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

function DriveNote() {
  return (
    <p className="text-table text-text-muted">
      社團 Google 雲端硬碟裡的試算表、資料夾與企劃書<span className="font-medium text-text">不會被刪除</span>，那是社團自己的資料，之後仍可在雲端硬碟開啟。
    </p>
  );
}

function DangerZonePreview({ lead }: { lead: boolean }) {
  return (
    <section aria-label="危險區域" className="overflow-hidden rounded-card border border-red-dot">
      <div className="flex items-center gap-2 border-b border-red-bg bg-red-bg px-4 py-2.5 text-red-fg">
        <IconAlert size={14} />
        <h3 className="text-body font-semibold">危險區域</h3>
      </div>
      {lead && (
        <DangerRow
          title="重設社團"
          description="刪除這個社團在系統裡的所有資料，所有成員都會被移出。完成後回到首頁，再登入會從設定的第一步開始。"
          action={<Button variant="danger" size="sm" icon={<IconTrash size={14} />}>重設社團</Button>}
        />
      )}
      <DangerRow
        title="刪除我的帳號"
        description={lead ? "你是公關長，社團還有其他成員。請先到「成員與權限」移除其他成員，或改用上方的「重設社團」。" : "把你移出社團，並刪除你的個人資料與登入帳號。社團的其他資料不受影響。"}
        action={<Button variant="danger" size="sm" icon={<IconTrash size={14} />} disabled={lead}>刪除我的帳號</Button>}
      />
      {lead && (
        <div className="border-t border-red-bg bg-surface px-4 py-3">
          <DriveNote />
        </div>
      )}
    </section>
  );
}

export function DangerSection() {
  return (
    <PreviewSection id="danger" title="設定頁危險區域" description="重設社團只有公關長看得到；確認時要輸入社團名稱，按鈕寫「永久刪除，無法復原」。">
      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label={`公關長（${LEAD.name}，社團還有其他成員）`} title="設定" icon={<IconSettings />}>
          <DangerZonePreview lead />
        </Screen>
        <div className="flex flex-col gap-6">
          <Screen label="組員" title="設定" icon={<IconSettings />}>
            <DangerZonePreview lead={false} />
          </Screen>
          <Screen label="重設社團的確認框內容（正式頁用 ConfirmDialog）">
            <div className="max-w-md space-y-3">
              <p className="text-heading font-semibold text-text">重設「{CLUB}」</p>
              <p className="text-body text-text-muted">以下資料會永久刪除，無法復原：</p>
              <ul className="list-disc space-y-0.5 pl-5 text-table text-text">
                {CLEARED.map((t) => <li key={t}>{t}</li>)}
              </ul>
              <DriveNote />
              <label className="block text-table text-text-muted" htmlFor="preview-confirm-club">
                請輸入社團名稱 <span className="font-semibold text-text">{CLUB}</span> 確認
              </label>
              <Input id="preview-confirm-club" readOnly placeholder={CLUB} />
              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <Button>取消</Button>
                <Button variant="danger" disabled>永久刪除，無法復原</Button>
              </div>
            </div>
          </Screen>
        </div>
      </div>
    </PreviewSection>
  );
}
