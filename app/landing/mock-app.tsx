import type { ReactNode } from "react";

import {
  Avatar,
  Badge,
  Card,
  IconCheck,
  IconEdit,
  IconEvent,
  IconHome,
  IconImport,
  IconMail,
  IconMembers,
  IconRecord,
  IconSearch,
  IconSend,
  IconSettings,
  IconSparkle,
  IconTasks,
  IconVendor,
  Kbd,
  StatusChip,
  Stepper,
  cn,
} from "@/components/ui";

// Landing 頁的產品預覽：用 M1 的元件與 token 畫的「靜態」App 畫面（不是截圖，縮放不會糊）。
// 示範資料全部虛構（示範社團、示範咖啡、範例文具、王小明、陳小華），不放真實品牌。
// 這個檔案不能用 hook：hero 的分頁切換（client）和功能段落（server）都會用到。

export type PreviewScreen = "agent" | "assign" | "import";

const NAV: Array<{ label: string; icon: ReactNode; block?: string; screen?: PreviewScreen }> = [
  { label: "首頁", icon: <IconHome size={14} />, screen: "agent" },
  { label: "待辦", icon: <IconTasks size={14} /> },
  { label: "邀約信", icon: <IconMail size={14} /> },
];
const RECORDS: Array<{ label: string; icon: ReactNode; block: string; screen?: PreviewScreen }> = [
  { label: "活動", icon: <IconEvent size={11} />, block: "bg-orange-dot" },
  { label: "廠商", icon: <IconVendor size={11} />, block: "bg-blue-dot", screen: "assign" },
  { label: "往來紀錄", icon: <IconRecord size={11} />, block: "bg-purple-dot" },
];
const ADMIN: Array<{ label: string; icon: ReactNode; screen?: PreviewScreen }> = [
  { label: "匯入舊資料", icon: <IconImport size={14} />, screen: "import" },
  { label: "成員與權限", icon: <IconMembers size={14} /> },
  { label: "設定", icon: <IconSettings size={14} /> },
];

const TITLE: Record<PreviewScreen, string> = { agent: "首頁", assign: "廠商", import: "匯入舊資料" };

/** 縮小版 App：左側欄（窄螢幕時隱藏，變單欄）＋頁首＋內容 */
export function MockApp({ screen }: { screen: PreviewScreen }) {
  return (
    <div className="flex h-full min-h-0 bg-canvas text-left">
      <aside className="hidden w-48 shrink-0 flex-col border-r border-border bg-surface md:flex">
        <div className="flex h-11 items-center gap-2 border-b border-border px-3">
          <Avatar name="示範社團" size={20} shape="square" />
          <span className="truncate text-table font-semibold text-text">示範社團</span>
        </div>
        <div className="px-2 pt-2">
          <div className="flex h-7 items-center gap-1.5 rounded-control border border-border bg-canvas px-2 text-caption text-text-faint">
            <IconSearch size={12} />
            <span className="flex-1">搜尋或問 Agent</span>
            <Kbd>⌘K</Kbd>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5 p-2" aria-hidden="true">
          {NAV.map((n) => <NavRow key={n.label} active={n.screen === screen} icon={n.icon} label={n.label} />)}
          <p className="px-2 pt-3 pb-1 text-caption text-text-faint">紀錄</p>
          {RECORDS.map((n) => (
            <NavRow
              key={n.label}
              active={n.screen === screen}
              icon={<span className={cn("inline-flex size-4 items-center justify-center rounded-sm text-canvas", n.block)}>{n.icon}</span>}
              label={n.label}
            />
          ))}
          <p className="px-2 pt-3 pb-1 text-caption text-text-faint">管理</p>
          {ADMIN.map((n) => <NavRow key={n.label} active={n.screen === screen} icon={n.icon} label={n.label} />)}
        </nav>
        <div className="mt-auto flex items-center gap-2 border-t border-border px-3 py-2.5">
          <Avatar name="王小明" size={20} />
          <span className="min-w-0">
            <span className="block truncate text-caption font-medium text-text">王小明</span>
            <span className="block truncate text-caption text-text-faint">公關長</span>
          </span>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-11 shrink-0 items-center border-b border-border px-4 text-body font-semibold text-text">{TITLE[screen]}</div>
        <div className="min-h-0 flex-1 overflow-hidden p-4">
          {screen === "agent" && <AgentChatMock />}
          {screen === "assign" && <AssignMock />}
          {screen === "import" && <ImportMock />}
        </div>
      </div>
    </div>
  );
}

function NavRow({ icon, label, active }: { icon: ReactNode; label: string; active?: boolean }) {
  return (
    <div
      className={cn(
        "flex h-7 items-center gap-2 rounded-control px-2 text-table",
        active ? "bg-rose-subtle font-medium text-rose-strong" : "text-text-muted",
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </div>
  );
}

/** 首頁 Agent 對話：使用者說一句話 → Agent 回一張邀約信卡片（要人按確認才寄） */
export function AgentChatMock({ compact }: { compact?: boolean }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3">
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-card bg-subtle px-3 py-2 text-table text-text">幫我寫一封邀請示範咖啡贊助春季音樂會的信</p>
      </div>
      <div className="flex gap-2">
        <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-rose-subtle text-rose-strong">
          <IconSparkle size={13} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-table text-text">已依示範咖啡的往來紀錄擬好邀約信，寄出前請確認內容。</p>
          <InvitationCardMock compact={compact} />
        </div>
      </div>
    </div>
  );
}

export function InvitationCardMock({ compact }: { compact?: boolean }) {
  return (
    <Card className="mt-2 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="truncate text-table font-semibold text-text">邀請示範咖啡贊助春季音樂會</span>
        <StatusChip status="draft" />
      </div>
      <dl className="grid grid-cols-[48px_1fr] gap-x-2 gap-y-1 px-3 pt-2 text-caption">
        <dt className="text-text-muted">收件人</dt>
        <dd className="truncate text-text">contact@demo-coffee.example</dd>
        <dt className="text-text-muted">附件</dt>
        <dd className="truncate text-text">春季音樂會企劃書.pdf</dd>
      </dl>
      {!compact && (
        <p className="mx-3 mt-2 rounded-control bg-surface px-2.5 py-2 text-caption leading-relaxed text-text-muted">
          示範咖啡您好，我們是示範社團公關部。今年春季音樂會預計吸引三百位同學參與，想邀請貴店成為合作夥伴……
        </p>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pt-2 text-caption text-green-fg">
        <span className="inline-flex items-center gap-1"><IconCheck size={12} />收件人格式正確</span>
        <span className="inline-flex items-center gap-1"><IconCheck size={12} />今日額度內</span>
      </div>
      <div className="mt-2 flex justify-end gap-1.5 border-t border-border px-3 py-2">
        <span className="inline-flex h-6 items-center gap-1 rounded-control border border-border-strong px-2 text-caption text-text"><IconEdit size={12} />修改</span>
        <span className="inline-flex h-6 items-center gap-1 rounded-control bg-rose-strong px-2 text-caption font-medium text-canvas"><IconSend size={12} />核准並寄出</span>
      </div>
    </Card>
  );
}

const VENDORS: Array<{ name: string; event: string; owner?: string; status: "unassigned" | "assigned" | "sent" | "draft" }> = [
  { name: "示範咖啡", event: "春季音樂會", owner: "王小明", status: "sent" },
  { name: "範例文具", event: "春季音樂會", owner: "陳小華", status: "draft" },
  { name: "示範書店", event: "春季音樂會", owner: "陳小華", status: "assigned" },
  { name: "範例飲料行", event: "迎新茶會", status: "unassigned" },
  { name: "示範印刷", event: "迎新茶會", status: "unassigned" },
  { name: "範例便當", event: "迎新茶會", owner: "王小明", status: "assigned" },
];

/** 廠商表格：公關長把廠商分配給組員 */
export function AssignMock({ rows = VENDORS.length }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {[["全部", 6], ["未分配", 2], ["分配給我", 2]].map(([label, n], i) => (
          <span key={label} className={cn("inline-flex h-6 items-center gap-1 rounded-control border px-2 text-caption", i === 1 ? "border-border-strong bg-subtle font-medium text-text" : "border-border text-text-muted")}>
            {label}<span className="tabular-nums text-text-faint">{n}</span>
          </span>
        ))}
      </div>
      <div className="overflow-hidden rounded-card border border-border">
        <div className="grid h-8 grid-cols-[1.3fr_1fr_1fr_1.1fr] items-center gap-2 border-b border-border bg-surface px-3 text-caption text-text-muted">
          <span>廠商名稱</span><span>活動</span><span>負責人</span><span>狀態</span>
        </div>
        {VENDORS.slice(0, rows).map((v) => (
          <div key={v.name} className="grid h-9 grid-cols-[1.3fr_1fr_1fr_1.1fr] items-center gap-2 border-b border-border px-3 text-table last:border-b-0">
            <span className="truncate font-medium text-text">{v.name}</span>
            <span className="truncate text-text-muted">{v.event}</span>
            <span className="min-w-0">
              {v.owner ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-text"><Avatar name={v.owner} size={16} /><span className="truncate">{v.owner}</span></span>
              ) : (
                <span className="inline-flex h-5 items-center rounded-control border border-dashed border-border-strong px-1.5 text-caption text-text-faint">分配</span>
              )}
            </span>
            <span><StatusChip status={v.status} /></span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 匯入舊資料：只要確認三個欄位 */
export function ImportMock({ showStepper = true }: { showStepper?: boolean }) {
  const rows: Array<[string, string]> = [["廠商名稱", "廠商名稱"], ["聯絡方式", "聯絡方式、電話"], ["備註", "備註"]];
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      {showStepper && <Stepper steps={[{ label: "上傳" }, { label: "確認欄位" }, { label: "整理" }, { label: "完成" }]} current={1} />}
      <div className="overflow-hidden rounded-card border border-border">
        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2">
          <span className="truncate text-table font-medium text-text">114 學年招商紀錄.xlsx</span>
          <Badge tone="green" dot>已自動選好</Badge>
        </div>
        {rows.map(([target, source]) => (
          <div key={target} className="flex h-10 items-center justify-between gap-3 border-b border-border px-3 text-table last:border-b-0">
            <span className="font-medium text-text">{target}</span>
            <span className="inline-flex h-7 min-w-0 max-w-[60%] items-center truncate rounded-control border border-border-strong bg-canvas px-2 text-text">{source}</span>
          </div>
        ))}
      </div>
      <p className="text-caption text-text-muted">其他 8 欄會保存在舊資料封存區，不會寫進廠商名單</p>
      <div className="flex justify-end">
        <span className="inline-flex h-7 items-center rounded-control bg-rose-strong px-2.5 text-table font-medium text-canvas">確認，開始整理</span>
      </div>
    </div>
  );
}

/** 瀏覽器外框（淡漸層外框＋網址列） */
export function BrowserFrame({ children, className, url = "sponsor-mate.example/dashboard" }: { children: ReactNode; className?: string; url?: string }) {
  return (
    <div className={cn("rounded-xl bg-linear-to-b from-rose-soft via-subtle to-canvas p-2 sm:p-3", className)}>
      <div className="overflow-hidden rounded-card border border-border bg-canvas shadow-dialog">
        <div className="flex h-9 items-center gap-3 border-b border-border bg-surface px-3" aria-hidden="true">
          <span className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-border-strong" />
            <span className="size-2.5 rounded-full bg-border-strong" />
            <span className="size-2.5 rounded-full bg-border-strong" />
          </span>
          <span className="mx-auto flex h-5 w-full max-w-xs items-center justify-center truncate rounded-control bg-canvas px-2 text-caption text-text-faint">{url}</span>
          <span className="w-10" />
        </div>
        {children}
      </div>
    </div>
  );
}
