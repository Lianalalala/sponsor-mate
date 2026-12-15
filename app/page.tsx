import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { ButtonLink, IconArrowRight, IconDrive, IconMembers, IconShield, Skeleton } from "@/components/ui";
import { getRequestUser } from "@/lib/request-user";
import BrandLogo from "./components/brand-logo";
import { AccountMenu } from "./landing/account-menu";
import { AgentChatMock, AssignMock, BrowserFrame, ImportMock } from "./landing/mock-app";
import { ProductPreview } from "./landing/product-preview";

// Landing 頁（12/15 M10 改版，版型參考 Attio 官網）：置中大標題＋產品預覽＋功能段落＋信任說明。
// 示範畫面用 M1 元件畫（app/landing/mock-app.tsx），資料全部虛構；不放推薦語、合作 logo、使用數字。
// 連接社團帳號、建立資料庫的 API 完成後會導回「/」並帶結果代碼，這種情況直接轉給 /start 處理。

const RESULT_KEYS = ["connect", "connect_error", "sheet", "sheet_error"];

async function ResultRedirect(props: PageProps<"/">) {
  const params = await props.searchParams;
  const query = new URLSearchParams();
  for (const key of RESULT_KEYS) {
    const value = params[key];
    if (typeof value === "string") query.set(key, value);
  }
  if (query.size > 0) redirect(`/start?${query.toString()}`);
  return null;
}

type Viewer = { state: "signed_in"; name: string; email: string } | { state: "signed_out" } | { state: "unavailable" };

async function loadViewer(): Promise<Viewer> {
  try {
    const user = await getRequestUser();
    return user ? { state: "signed_in", name: user.name, email: user.email } : { state: "signed_out" };
  } catch {
    return { state: "unavailable" };
  }
}

async function NavActions() {
  const viewer = await loadViewer();
  if (viewer.state === "unavailable") {
    return <Link href="/login" role="alert" className="text-table text-text underline">暫時無法確認登入，查看狀態</Link>;
  }
  if (viewer.state === "signed_in") {
    return (
      <>
        <ButtonLink href="/start" variant="primary">繼續使用</ButtonLink>
        <AccountMenu name={viewer.name} email={viewer.email} />
      </>
    );
  }
  return <SignedOutActions />;
}

function SignedOutActions() {
  return (
    <>
      <ButtonLink href="/onboarding" variant="secondary">登入</ButtonLink>
      <ButtonLink href="/onboarding" variant="primary">免費開始</ButtonLink>
    </>
  );
}

async function HeroCta() {
  const viewer = await loadViewer();
  if (viewer.state === "signed_in") {
    return <ButtonLink href="/start" variant="primary" icon={<IconArrowRight />} className="h-10 px-5 text-heading">繼續使用</ButtonLink>;
  }
  return <ButtonLink href="/onboarding" variant="primary" className="h-10 px-5 text-heading">免費開始</ButtonLink>;
}

const FEATURES: Array<{ id: string; eyebrow: string; title: string; body: string; preview: ReactNode }> = [
  {
    id: "agent",
    eyebrow: "Agent 擬稿",
    title: "說一句話，邀約信就準備好",
    body: "在首頁告訴 Agent 想邀請哪家廠商，它會參考往來紀錄與活動資料擬好信件。每一封信都以卡片呈現，由你確認內容後按下「核准並寄出」，系統才會寄出。",
    preview: <AgentChatMock compact />,
  },
  {
    id: "assign",
    eyebrow: "分工",
    title: "公關長分配，組員只看自己的待辦",
    body: "公關長看得到全部廠商，可以分配給組員或自己。組員登入後只看到分配給自己的廠商，寫好的信依社團設定直接寄出或送公關長審核。",
    preview: <AssignMock rows={4} />,
  },
  {
    id: "import",
    eyebrow: "匯入與交接",
    title: "歷屆資料一次匯入，換屆不再斷層",
    body: "把歷屆的 Excel、CSV 上傳，只要確認廠商名稱、聯絡方式、備註三個欄位，其他欄位自動封存。資料存在社團自己的 Google 雲端硬碟，學弟妹接手就看得到完整紀錄。",
    preview: <ImportMock showStepper={false} />,
  },
];

const TRUST: Array<{ icon: ReactNode; title: string; body: string }> = [
  { icon: <IconShield size={18} />, title: "每一封信都經過你確認才寄出", body: "Agent 只負責準備草稿，沒有人按下確認，任何一封信都不會寄出。" },
  { icon: <IconDrive size={18} />, title: "資料存在社團自己的 Google 雲端硬碟", body: "廠商名單與往來紀錄寫在社團帳號的試算表，不鎖在系統裡。" },
  { icon: <IconMembers size={18} />, title: "換屆時跟著社團帳號交接", body: "新任公關長接手社團帳號，就能繼續使用既有的資料與設定。" },
];

export default function LandingPage(props: PageProps<"/">) {
  return (
    <div className="min-h-screen bg-canvas text-text">
      <Suspense fallback={null}>
        <ResultRedirect {...props} />
      </Suspense>

      <header className="sticky top-0 z-40 border-b border-border bg-canvas">
        <nav className="mx-auto flex max-w-6xl items-center gap-8 px-4 py-3 sm:px-6">
          <Link href="/" aria-label="Sponsor Mate 最強一人公關部，回首頁" className="shrink-0">
            <BrandLogo />
          </Link>
          <div className="hidden gap-6 text-body text-text-muted md:flex">
            <a href="#features" className="hover:text-text">功能</a>
            <a href="#trust" className="hover:text-text">安心使用</a>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Suspense fallback={<Skeleton className="h-8 w-40" />}>
              <NavActions />
            </Suspense>
          </div>
        </nav>
      </header>

      <main>
        <section className="mx-auto flex max-w-6xl flex-col items-center px-4 pt-20 pb-16 text-center sm:px-6 sm:pt-28">
          <p className="rounded-full border border-border bg-canvas px-3 py-1 text-table text-text-muted">給大學社團公關部的 AI 招商助理</p>
          <h1 className="mt-7 max-w-3xl text-hero-sm font-semibold tracking-tight text-balance sm:text-hero">一個人，也能撐起整個公關部。</h1>
          <p className="mt-5 max-w-xl text-lead text-text-muted text-balance">
            從名單傳承到寄信，招商流程一站完成。Agent 擬好每一封邀約信，你只要確認再寄出。
          </p>
          <div className="mt-9">
            <Suspense fallback={<ButtonLink href="/onboarding" variant="primary" className="h-10 px-5 text-heading">免費開始</ButtonLink>}>
              <HeroCta />
            </Suspense>
          </div>
          <div className="mt-16 w-full max-w-5xl">
            <ProductPreview />
          </div>
        </section>

        <section id="features" className="border-t border-border bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col gap-20 px-4 py-20 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-table font-medium text-rose-strong">功能</p>
              <h2 className="mt-2 text-hero-sm font-semibold tracking-tight text-balance">招商的每一步，都有人幫你準備好</h2>
            </div>
            {FEATURES.map((f, i) => (
              <article key={f.id} className="grid items-center gap-8 md:grid-cols-2 md:gap-14">
                <div className={i % 2 === 1 ? "md:order-2" : undefined}>
                  <p className="text-table font-medium text-text-muted">{f.eyebrow}</p>
                  <h3 className="mt-2 text-display font-semibold text-text sm:text-title">{f.title}</h3>
                  <p className="mt-3 text-body text-text-muted">{f.body}</p>
                </div>
                <div aria-hidden="true">
                  <BrowserFrame url="sponsor-mate.example">
                    <div className="p-4">{f.preview}</div>
                  </BrowserFrame>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section id="trust" className="border-t border-border">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-table font-medium text-rose-strong">安心使用</p>
              <h2 className="mt-2 text-hero-sm font-semibold tracking-tight text-balance">由你決定，資料留在社團</h2>
            </div>
            <ul className="mt-12 grid gap-4 md:grid-cols-3">
              {TRUST.map((t) => (
                <li key={t.title} className="rounded-card border border-border bg-canvas p-5">
                  <span className="inline-flex size-8 items-center justify-center rounded-control bg-rose-subtle text-rose-strong">{t.icon}</span>
                  <p className="mt-3 text-heading font-semibold text-text">{t.title}</p>
                  <p className="mt-1.5 text-body text-text-muted">{t.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t border-border bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col items-center px-4 py-20 text-center sm:px-6">
            <h2 className="text-hero-sm font-semibold tracking-tight text-balance">準備好開始這學期的招商了嗎？</h2>
            <p className="mt-3 text-lead text-text-muted">用 Google 帳號登入，幾分鐘內完成設定。</p>
            <div className="mt-8">
              <Suspense fallback={<ButtonLink href="/onboarding" variant="primary" className="h-10 px-5 text-heading">免費開始</ButtonLink>}>
                <HeroCta />
              </Suspense>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-8 text-center text-caption text-text-muted">
        最強一人公關部・115-1 NTU Challengers
      </footer>
    </div>
  );
}
