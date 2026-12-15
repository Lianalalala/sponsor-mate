"use client";

import { useState, type ReactNode } from "react";

import {
  Avatar,
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  CardHeader,
  CountBadge,
  EmptyState,
  Field,
  IconFile,
  IconMail,
  IconPlus,
  IconSparkle,
  IconVendor,
  Input,
  Kbd,
  PageHeader,
  Person,
  ProgressBar,
  Select,
  Skeleton,
  StackedBar,
  STATUS,
  StatusChip,
  StepList,
  Stepper,
  Table,
  TableSkeleton,
  TBody,
  Td,
  Textarea,
  Th,
  THead,
  Tooltip,
  Tr,
  BulkActionBar,
  checkCellClass,
  type StatusKey,
} from "@/components/ui";
import { Checkbox, ConfirmDialog, DetailRow, Dialog, DropdownMenu, FilterChips, SidePanel, Switch, Tabs, useSelection, useToast } from "@/components/ui/client";

// 示範資料全部虛構
const ROWS = [
  { id: "v1", name: "示範咖啡", contact: "hello@demo-coffee.example", owner: "王小明", status: "assigned" as StatusKey },
  { id: "v2", name: "範例文具", contact: "02-0000-0000", owner: "", status: "unassigned" as StatusKey },
  { id: "v3", name: "樣本書店", contact: "books@sample.example", owner: "陳小華", status: "draft" as StatusKey },
  { id: "v4", name: "測試餐飲", contact: "food@test.example", owner: "王小明", status: "sent" as StatusKey },
  { id: "v5", name: "虛構運動", contact: "—", owner: "", status: "do_not_contact" as StatusKey },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-border py-6">
      <h2 className="mb-3 text-caption font-medium text-text-faint">{title}</h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

export default function UiGallery() {
  const { toast } = useToast();
  const [sw, setSw] = useState(true);
  const [tab, setTab] = useState<"all" | "history">("all");
  const [chip, setChip] = useState<"all" | "unassigned" | "mine">("all");
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [panel, setPanel] = useState(false);
  const sel = useSelection(ROWS.map((r) => r.id), (id) => ROWS.find((r) => r.id === id)?.status !== "do_not_contact");

  return (
    <div className="min-h-screen bg-canvas">
      <PageHeader
        title="元件總覽"
        crumbs={[{ label: "開發工具" }]}
        actions={<><Button size="sm" variant="ghost">次要操作</Button><Button size="sm" variant="primary" icon={<IconPlus />}>新增廠商</Button></>}
      />
      <div className="mx-auto max-w-5xl px-6 pb-24">
        <Section title="Button（primary／secondary／ghost／danger；sm／md）">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary">核准並寄出</Button>
            <Button variant="secondary">稍後再確認</Button>
            <Button variant="ghost">取消</Button>
            <Button variant="danger">永久刪除，無法復原</Button>
            <Button variant="primary" loading>寄送中</Button>
            <Button disabled>停用</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" icon={<IconSparkle />}>請 Agent 擬稿</Button>
            <Button size="sm">分配</Button>
            <Button size="sm" variant="ghost">更多</Button>
            <ButtonLink size="sm" href="/dev/ui">連結按鈕</ButtonLink>
          </div>
        </Section>

        <Section title="Input／Textarea／Select／Checkbox／Switch">
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <Field label="廠商名稱" required hint="例如：示範咖啡">{(p) => <Input placeholder="輸入廠商名稱" {...p} />}</Field>
            <Field label="聯絡方式" error="請輸入 Email 或電話">{(p) => <Input defaultValue="hello@" {...p} />}</Field>
            <Field label="負責人">{(p) => <Select {...p}><option>王小明</option><option>陳小華</option></Select>}</Field>
            <Field label="停用欄位">{(p) => <Input disabled defaultValue="不能改" {...p} />}</Field>
            <Field label="備註" className="sm:col-span-2">{(p) => <Textarea placeholder="寫點什麼…" {...p} />}</Field>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Checkbox label="已確認寄件內容" defaultChecked />
            <Checkbox label="部分選取" indeterminate />
            <Checkbox label="停用" disabled />
          </div>
          <div className="max-w-xl rounded-card border border-border p-4">
            <Switch
              checked={sw}
              onChange={setSw}
              label="組員可自行寄信"
              description={sw ? "開：組員寫好可以直接寄出。" : "關：組員寫好要送公關長審核。"}
            />
          </div>
        </Section>

        <Section title="StatusChip／Badge／CountBadge／Avatar／Kbd／Tooltip">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(STATUS) as StatusKey[]).map((k) => <StatusChip key={k} status={k} />)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>中性</Badge><Badge tone="rose">品牌</Badge><Badge tone="blue">資訊</Badge>
            <CountBadge count={3} /><CountBadge count={128} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Avatar name="示範社團" shape="square" size={28} />
            <Avatar name="王小明" size={28} />
            <Avatar name="陳小華" size={28} />
            <Person name="林小美" sub="組員" />
            <span className="flex gap-0.5"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
            <Tooltip content="每一封信都經你確認才寄出"><Button size="sm">滑過我</Button></Tooltip>
          </div>
        </Section>

        <Section title="Card／Callout">
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <CardHeader title="耶誕舞會" description="12/20・招商進行中" actions={<Button size="sm">查看</Button>} />
              <CardBody className="text-table text-text-muted">已分配 12 家・已寄出 5 家</CardBody>
            </Card>
            <div className="flex flex-col gap-2">
              <Callout tone="info" title="提示">匯入完成後，回首頁建立第一個活動。</Callout>
              <Callout tone="success">已寄出給示範咖啡。</Callout>
              <Callout tone="warning">寄送結果待確認：請到 Gmail 寄件備份確認。</Callout>
              <Callout tone="error" title="讀不到社團試算表">請到設定重新連接社團 Google 帳號，再試一次。</Callout>
            </div>
          </div>
        </Section>

        <Section title="Tabs／FilterChips／DropdownMenu">
          <Tabs label="匯入" value={tab} onChange={setTab} items={[{ id: "all", label: "匯入" }, { id: "history", label: "紀錄", count: 3 }]} />
          <FilterChips
            label="篩選"
            value={chip}
            onChange={setChip}
            items={[{ id: "all", label: "全部", count: 32 }, { id: "unassigned", label: "未分配", count: 12 }, { id: "mine", label: "分配給我", count: 4 }]}
          />
          <DropdownMenu
            items={[{ kind: "label", label: "分配給" }, { label: "我自己" }, { label: "王小明" }, { label: "陳小華" }, { kind: "separator" }, { label: "取消分配", danger: true }]}
            trigger={(p) => <Button size="sm" {...p}>分配給 ▾</Button>}
          />
        </Section>

        <Section title="Table（固定表頭、列 hover、勾選、批次操作列）＋ SidePanel">
          <Table maxHeight="260px">
            <THead>
              <tr>
                <Th className={checkCellClass}><Checkbox aria-label="全選" checked={sel.allChecked} indeterminate={sel.someChecked} onChange={sel.toggleAll} /></Th>
                <Th>廠商名稱</Th><Th>聯絡方式</Th><Th>負責人</Th><Th>狀態</Th>
              </tr>
            </THead>
            <TBody>
              {ROWS.map((r) => {
                const blocked = r.status === "do_not_contact";
                return (
                  <Tr key={r.id} selected={sel.has(r.id)} interactive onClick={() => setPanel(true)}>
                    <Td className={checkCellClass} onClick={(e) => e.stopPropagation()}>
                      <Checkbox aria-label={`選取 ${r.name}`} checked={sel.has(r.id)} disabled={blocked} onChange={() => sel.toggle(r.id)} title={blocked ? "要求停止聯絡，不能分配" : undefined} />
                    </Td>
                    <Td className="font-medium"><span className="inline-flex items-center gap-2"><span className="flex size-4 items-center justify-center rounded-[4px] bg-blue-dot text-canvas"><IconVendor size={10} /></span>{r.name}</span></Td>
                    <Td className="text-text-muted">{r.contact}</Td>
                    <Td>{r.owner ? <Person name={r.owner} /> : <span className="text-text-faint">—</span>}</Td>
                    <Td><StatusChip status={r.status} /></Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
          <BulkActionBar count={sel.selected.length} onClear={sel.clear}>
            <DropdownMenu side="top" items={[{ label: "我自己" }, { label: "王小明" }]} trigger={(p) => <Button size="sm" variant="primary" {...p}>分配給成員 ▾</Button>} />
          </BulkActionBar>
          <SidePanel open={panel} onClose={() => setPanel(false)} title="示範咖啡" subtitle="廠商・最後更新 12/15">
            <dl>
              <DetailRow label="聯絡方式">hello@demo-coffee.example</DetailRow>
              <DetailRow label="備註">【舊資料】去年贊助飲品券 50 張</DetailRow>
              <DetailRow label="耶誕舞會"><span className="inline-flex items-center gap-2"><Person name="王小明" /><StatusChip status="assigned" /></span></DetailRow>
            </dl>
          </SidePanel>
        </Section>

        <Section title="Dialog／ConfirmDialog／Toast">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDialog(true)}>開啟 Dialog</Button>
            <Button variant="danger" onClick={() => setConfirm(true)}>重設社團</Button>
            <Button onClick={() => toast({ title: "已分配 3 家給王小明", action: { label: "復原", onClick: () => toast({ title: "已復原", tone: "info" }) } })}>跳出 Toast</Button>
            <Button onClick={() => toast({ title: "寄出失敗", description: "請檢查網路後再試一次。", tone: "error" })}>錯誤 Toast</Button>
          </div>
          <Dialog open={dialog} onClose={() => setDialog(false)} title="確認分配" description="把 2 家廠商分配給王小明。" footer={<><Button onClick={() => setDialog(false)}>取消</Button><Button variant="primary" onClick={() => setDialog(false)}>確認分配</Button></>}>
            <ul className="list-inside list-disc text-body text-text-muted"><li>示範咖啡</li><li>範例文具</li></ul>
          </Dialog>
          <ConfirmDialog
            open={confirm}
            onClose={() => setConfirm(false)}
            onConfirm={() => setConfirm(false)}
            danger
            title="重設社團"
            description="會刪除這個社團在系統裡的所有資料。社團雲端硬碟裡的試算表不會刪除。"
            confirmText="示範社團"
            confirmLabel="永久刪除，無法復原"
          />
        </Section>

        <Section title="ProgressBar／StackedBar／Stepper／StepList">
          <div className="max-w-md">
            <p className="mb-1.5 text-table tabular-nums text-text-muted">已整理 150／396 列</p>
            <ProgressBar value={150} max={396} label="整理進度" />
          </div>
          <div className="max-w-md"><StackedBar parts={[{ label: "已寄出", value: 5, className: "bg-green-dot" }, { label: "已分配", value: 12, className: "bg-blue-dot" }, { label: "未分配", value: 15, className: "bg-gray-dot" }]} /></div>
          <Stepper current={1} steps={[{ label: "上傳檔案" }, { label: "對應欄位" }, { label: "整理" }, { label: "完成" }]} />
          <StepList current={2} steps={[{ label: "整理" }, { label: "檢查重複" }, { label: "寫入廠商名單" }, { label: "封存舊資料" }]} />
        </Section>

        <Section title="EmptyState／Skeleton">
          <Card><EmptyState icon={<IconFile />} title="還沒有匯入紀錄" description="匯入歷屆廠商名單後，紀錄會出現在這裡。" action={<Button variant="primary" size="sm">匯入舊資料</Button>} /></Card>
          <Card><EmptyState icon={<IconMail />} title="沒有待寄的邀約信" description="請 Agent 幫你擬稿，或到廠商頁分配廠商。" /></Card>
          <div className="flex items-center gap-3"><Skeleton className="size-8 rounded-full" /><Skeleton className="h-3 w-48" /></div>
          <TableSkeleton rows={3} />
        </Section>
      </div>
    </div>
  );
}
