"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, startTransition, use, useState, useSyncExternalStore, type ReactNode } from "react";

import { CommandPalette } from "@/components/command-palette";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import {
  IconCheck,
  IconChevronDown,
  IconClose,
  IconEvent,
  IconHome,
  IconImport,
  IconLogout,
  IconMail,
  IconMembers,
  IconRecord,
  IconSearch,
  IconSettings,
  IconTasks,
  IconVendor,
} from "@/components/ui/icons";
import { Kbd } from "@/components/ui/kbd";
import { LinkPendingHint } from "@/components/ui/link-pending";
import { startRouteProgress } from "@/components/ui/route-progress";
import { CountBadge } from "@/components/ui/status-chip";
import { authClient } from "@/lib/auth-client";
import type { MemberRole } from "@/lib/members";

// 共用的左側邊欄（12/15 M1 改版：Attio 風格）。
// 理想用法是在首頁跟 Agent 講話；側邊欄用來追蹤狀態，並保留所有手動操作的入口。
// 只是導覽；每一頁在伺服器端會再檢查一次權限，藏起連結不算權限控管。
// 手機寬度時變成頁面最上面的一條，選單橫排。

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  /** 「紀錄」類用小色塊圖示（Attio 的 Records） */
  block?: string;
  /** false＝不背景預載。其他連結用 Next 預設的預載（auto：先預載到該頁的 loading.tsx 骨架，點下去馬上換畫面） */
  prefetch?: false;
}
interface NavSection {
  /** 沒有標題的是最上面那一組 */
  title?: string;
  items: NavItem[];
}

const NAV: Record<MemberRole, NavSection[]> = {
  pr_lead: [
    {
      items: [
        { href: "/dashboard", label: "首頁", icon: <IconHome /> },
        { href: "/tasks", label: "待辦", icon: <IconTasks /> },
        { href: "/mail", label: "邀約信", icon: <IconMail /> },
      ],
    },
    {
      title: "紀錄",
      items: [
        { href: "/activities", label: "活動", icon: <IconEvent size={12} />, block: "bg-orange-dot" },
        { href: "/workspace/vendors", label: "廠商", icon: <IconVendor size={12} />, block: "bg-blue-dot" },
        { href: "/workspace/records", label: "往來紀錄", icon: <IconRecord size={12} />, block: "bg-purple-dot" },
      ],
    },
    {
      title: "管理",
      items: [
        // 不預載：/import 一載入就會讀社團試算表，背景預載被中斷時會在 log 留下假的「讀取失敗」。
        // 點下去仍會馬上有回應：連結旁的 LinkPendingHint（useLinkStatus）轉圈＋頁面最上方的進度條，接著顯示 /import 的 loading.tsx 骨架。
        { href: "/import", label: "匯入舊資料", icon: <IconImport />, prefetch: false },
        { href: "/members", label: "成員與權限", icon: <IconMembers /> },
        { href: "/settings", label: "設定", icon: <IconSettings /> },
      ],
    },
  ],
  // M8：組員也用首頁 Agent；待辦取代原本的「我的工作」。設定頁可以刪除自己的帳號（C 線 M11）
  member: [
    {
      items: [
        { href: "/dashboard", label: "首頁", icon: <IconHome /> },
        { href: "/tasks", label: "待辦", icon: <IconTasks /> },
      ],
    },
    {
      title: "紀錄",
      items: [
        { href: "/workspace/vendors", label: "廠商", icon: <IconVendor size={12} />, block: "bg-blue-dot" },
        { href: "/workspace/records", label: "往來紀錄", icon: <IconRecord size={12} />, block: "bg-purple-dot" },
      ],
    },
    {
      title: "管理",
      items: [{ href: "/settings", label: "設定", icon: <IconSettings /> }],
    },
  ],
};

/** 側邊欄底部「開始設定」清單（P1）。全部完成就不顯示。 */
export interface SetupChecklist {
  items: Array<{ label: string; done: boolean; href: string }>;
}

export interface AppSidebarProps {
  role: MemberRole;
  roleLabel: string;
  clubName: string;
  userName: string;
  /** 選單項目旁的數字，例如待辦件數；key 是 href */
  badges?: Partial<Record<string, number>>;
  /** 要讀資料才知道的徽章（例如待辦件數）：先顯示選單，算好再補上（M8） */
  badgesLater?: Promise<Partial<Record<string, number>>>;
  setup?: SetupChecklist | null;
  /** 開始設定清單也可以晚一點才補上 */
  setupLater?: Promise<SetupChecklist | null>;
}

export default function AppSidebar({ role, roleLabel, clubName, userName, badges = {}, badgesLater, setup, setupLater }: AppSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [signOutError, setSignOutError] = useState("");

  // ⌘K 指令面板與 G＋H／T／V 快捷鍵（M12，M13 掛上）
  const [paletteOpen, setPaletteOpen] = useState(false);

  async function signOut() {
    setSignOutError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error();
      startRouteProgress();
      startTransition(() => {
        router.replace("/login");
        router.refresh();
      });
    } catch {
      setSignOutError("登出沒有完成，請重新整理頁面後再試一次。");
    }
  }

  const clubLabel = clubName || "我的社團";
  const menuItems =
    role === "pr_lead"
      ? [
          { label: "設定", icon: <IconSettings />, href: "/settings" },
          { label: "成員與權限", icon: <IconMembers />, href: "/members" },
          { kind: "separator" as const },
          { label: "登出", icon: <IconLogout />, onSelect: signOut },
        ]
      : [{ label: "登出", icon: <IconLogout />, onSelect: signOut }];

  return (
    <aside
      aria-label="側邊欄"
      className="flex flex-col gap-2 border-b border-border bg-surface px-2 py-2 md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:gap-3 md:overflow-y-auto md:border-r md:border-b-0"
    >
      <div className="flex items-center justify-between gap-2">
        <DropdownMenu
          items={menuItems}
          menuClassName="w-56"
          trigger={(props) => (
            <button
              type="button"
              {...props}
              className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control px-1.5 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-rose"
            >
              <Avatar name={clubLabel} shape="square" size={22} />
              <span className="min-w-0 truncate text-body font-semibold text-text">{clubLabel}</span>
              <IconChevronDown size={12} className="shrink-0 text-text-faint" />
            </button>
          )}
        />
        {/* 手機版：名字放在右上角 */}
        <span className="flex items-center gap-1.5 pr-1 text-table text-text-muted md:hidden">
          <Avatar name={userName} size={20} />
          {roleLabel}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="hidden h-8 items-center gap-2 rounded-control border border-border bg-canvas px-2 text-left text-table text-text-faint hover:border-border-strong hover:text-text-muted focus-visible:outline-2 focus-visible:outline-rose md:flex"
      >
        <IconSearch size={14} />
        <span className="flex-1">搜尋或問 Agent</span>
        <span className="flex gap-0.5"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
      </button>
      <CommandPalette role={role} canAskAgent open={paletteOpen} onOpenChange={setPaletteOpen} />
      <KeyboardShortcuts role={role} />

      <nav aria-label="主選單" className="flex flex-wrap gap-0.5 md:flex-col md:gap-3">
        {NAV[role].map((section, index) => (
          <div key={section.title ?? index} className="contents md:block">
            {section.title && <p className="hidden px-2 pb-1 text-caption font-medium text-text-faint md:block">{section.title}</p>}
            <ul className="contents md:flex md:flex-col md:gap-px">
              {section.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const badge = badges[item.href];
                return (
                  <li key={item.href} className="contents md:block">
                    <Link
                      href={item.href}
                      prefetch={item.prefetch}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-8 items-center gap-2 rounded-control px-2 text-body focus-visible:outline-2 focus-visible:outline-rose",
                        active ? "bg-rose-soft font-medium text-rose-strong" : "text-text hover:bg-hover",
                      )}
                    >
                      {item.block ? (
                        <span className={cn("flex size-4 items-center justify-center rounded-[4px] text-canvas", item.block)}>{item.icon}</span>
                      ) : (
                        <span className={active ? "text-rose-strong" : "text-text-muted"}>{item.icon}</span>
                      )}
                      <span className="flex-1 truncate">{item.label}</span>
                      {/* 下一頁還沒準備好時，按下去立刻轉圈（F3） */}
                      <LinkPendingHint className={active ? "text-rose-strong" : "text-text-muted"} />
                      {badge ? <CountBadge count={badge} /> : badgesLater ? <Suspense fallback={null}><LaterBadge promise={badgesLater} href={item.href} /></Suspense> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {signOutError && <p role="alert" className="px-2 text-caption text-red-fg">{signOutError}</p>}

      <div className="mt-auto hidden flex-col gap-2 md:flex">
        {setup ? <SetupCard setup={setup} /> : setupLater ? <Suspense fallback={null}><LaterSetup promise={setupLater} /></Suspense> : null}
        <div className="flex items-center gap-2 border-t border-border px-1.5 pt-2.5 text-table">
          <Avatar name={userName} size={22} />
          <span className="min-w-0 flex-1 truncate font-medium text-text">{userName}</span>
          <span className="shrink-0 text-caption text-text-faint">{roleLabel}</span>
        </div>
      </div>
    </aside>
  );
}

function LaterBadge({ promise, href }: { promise: Promise<Partial<Record<string, number>>>; href: string }) {
  const count = use(promise)[href];
  return count ? <CountBadge count={count} /> : null;
}

function LaterSetup({ promise }: { promise: Promise<SetupChecklist | null> }) {
  const setup = use(promise);
  return setup ? <SetupCard setup={setup} /> : null;
}

const SETUP_HIDE_KEY = "sponsor-mate:setup-card-hidden";

function readSetupHidden(): boolean {
  try {
    return window.localStorage.getItem(SETUP_HIDE_KEY) === "1";
  } catch {
    return false; // 無法讀 localStorage（隱私模式）就照常顯示
  }
}
const subscribeStorage = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

function SetupCard({ setup }: { setup: SetupChecklist }) {
  const stored = useSyncExternalStore(subscribeStorage, readSetupHidden, () => false);
  const [dismissed, setHidden] = useState(false);
  const hidden = stored || dismissed;
  const done = setup.items.filter((i) => i.done).length;
  if (hidden || done === setup.items.length) return null;
  const next = setup.items.find((i) => !i.done);
  return (
    <section aria-label="開始設定" className="rounded-card border border-border bg-canvas p-3">
      <div className="flex items-center justify-between">
        <p className="text-table font-semibold text-text">完成設定 {done}／{setup.items.length}</p>
        <button
          type="button"
          aria-label="先隱藏開始設定清單"
          onClick={() => {
            setHidden(true);
            try { window.localStorage.setItem(SETUP_HIDE_KEY, "1"); } catch { /* 略過 */ }
          }}
          className="rounded-control p-0.5 text-text-faint hover:text-text focus-visible:outline-2 focus-visible:outline-rose"
        >
          <IconClose size={12} />
        </button>
      </div>
      <div className="mt-2 flex gap-1" aria-hidden="true">
        {setup.items.map((i) => <span key={i.label} className={cn("h-1 flex-1 rounded-full", i.done ? "bg-rose" : "bg-subtle")} />)}
      </div>
      <ul className="mt-2.5 flex flex-col gap-1">
        {setup.items.map((i) => (
          <li key={i.label}>
            <Link href={i.href} className={cn("flex items-center gap-2 rounded-control py-0.5 text-table hover:text-text", i.done ? "text-text-faint line-through" : i === next ? "font-medium text-text" : "text-text-muted")}>
              <span className={cn("flex size-3.5 items-center justify-center rounded-full border", i.done ? "border-green-dot bg-green-dot text-canvas" : "border-border-strong")}>
                {i.done && <IconCheck size={10} />}
              </span>
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
