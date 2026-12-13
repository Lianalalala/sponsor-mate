import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getCurrentUser } from "@/lib/current-member";
import BrandLogo from "./components/brand-logo";
import { SignOut } from "./sign-out";

// 開始頁（12/11，版型參考 Attio 首頁）。所有人都看得到；「免費開始」「登入」一律先到登入頁 /onboarding。
// 連接社團帳號、建立資料庫的 API 完成後會導回「/」並帶結果代碼，這種情況直接轉給 /start 處理。

const RESULT_KEYS = ["connect", "connect_error", "sheet", "sheet_error"];

async function Landing(props: PageProps<"/">) {
  const params = await props.searchParams;
  const query = new URLSearchParams();
  for (const key of RESULT_KEYS) {
    const value = params[key];
    if (typeof value === "string") query.set(key, value);
  }
  if (query.size > 0) redirect(`/start?${query.toString()}`);

  return (
    <div className="min-h-screen bg-cream text-ink">
      <header className="border-b border-line bg-cream">
        <nav className="mx-auto flex max-w-6xl items-center gap-8 px-6 py-4">
          <Link href="/" aria-label="Sponsor Mate 最強一人公關部，回首頁">
            <BrandLogo />
          </Link>
          <div className="hidden gap-6 text-ink-muted sm:flex">
            <a href="#features" className="hover:text-ink">功能</a>
            <a href="#how" className="hover:text-ink">怎麼開始</a>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Suspense fallback={<StartButtons signedIn={false} />}>
              <NavActions />
            </Suspense>
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl border-x border-line bg-cream px-6">
        <section className="flex flex-col items-center py-24 text-center sm:py-32">
          <p className="rounded-full border border-line bg-white px-4 py-1.5 text-sm text-ink-muted">給大學社團公關部的招商小幫手</p>
          <h1 className="mt-8 max-w-3xl text-4xl font-medium leading-tight tracking-tight sm:text-6xl">一個人，也能撐起整個公關部。</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-muted">
            整理歷屆廠商資料、準備招商信、提醒你下一步該聯絡誰。每一封信都由你確認後才寄出。
          </p>
          <Link href="/onboarding" className="mt-10 rounded-lg bg-rose-strong px-6 py-3 font-medium text-white hover:bg-rose-hover">
            免費開始
          </Link>
        </section>

        <section
          id="features"
          className="grid gap-4 border-t border-line py-16 sm:grid-cols-3"
          style={{ backgroundImage: "radial-gradient(#ead9c8 1px, transparent 1px)", backgroundSize: "16px 16px" }}
        >
          {[
            ["舊資料一次整理", "把歷屆的 Excel、CSV 丟進來，系統整理格式、找出重複的廠商，你確認後才寫進社團資料庫。"],
            ["逐封確認才寄出", "信件草稿、寄前檢核、每日寄信上限都由系統把關；沒有你按下確認，任何一封信都不會寄出。"],
            ["交接不再斷層", "資料存在社團自己的 Google 雲端硬碟，換屆時跟著社團帳號交接，學弟妹接手就看得到完整紀錄。"],
          ].map(([title, body]) => (
            <div key={title} className="rounded-2xl border border-line bg-white p-6">
              <p className="font-medium">{title}</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{body}</p>
            </div>
          ))}
        </section>

        <section id="how" className="border-t border-line py-16">
          <p className="text-center text-sm text-ink-muted">怎麼開始</p>
          <ol className="mx-auto mt-6 grid max-w-4xl gap-3 sm:grid-cols-3">
            {[
              ["公關長登入", "用個人 Google 帳號登入，連接社團的 Google 帳號"],
              ["建立資料庫", "在社團雲端硬碟建立試算表，匯入舊資料"],
              ["邀請組員", "組員用自己的帳號登入，分工聯絡廠商"],
            ].map(([title, body], i) => (
              <li key={title} className="flex gap-3 rounded-xl border border-line bg-white p-4">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-soft text-xs text-rose-strong">{i + 1}</span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="mt-1 block text-sm text-ink-muted">{body}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-line py-8 text-center text-xs text-ink-muted">
        最強一人公關部・115-1 NTU Challengers
      </footer>
    </div>
  );
}

export default function LandingPage(props: PageProps<"/">) {
  return <Suspense fallback={<p className="p-6" role="status">正在載入 Sponsor Mate…</p>}><Landing {...props} /></Suspense>;
}

async function NavActions() {
  const requestHeaders = await headers();
  let user, unavailable = false;
  try { user = await getCurrentUser(requestHeaders); } catch { unavailable = true; }
  if (unavailable) return <Link href="/login" role="alert" className="text-sm underline">暫時無法確認登入，查看狀態</Link>;
  return <StartButtons signedIn={user !== null} email={user?.email} />;
}

function StartButtons({ signedIn, email }: { signedIn: boolean; email?: string }) {
  if (signedIn) {
    return (
      <>
        <span className="hidden text-sm text-ink-muted md:inline">{email}</span>
        <SignOut />
        <Link href="/start" className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover">
          進入系統
        </Link>
      </>
    );
  }
  return (
    <>
      <Link href="/onboarding" className="rounded-lg border border-line-strong bg-white px-4 py-2 text-sm text-ink hover:bg-cream">
        登入
      </Link>
      <Link href="/onboarding" className="rounded-lg bg-rose-strong px-4 py-2 text-sm font-medium text-white hover:bg-rose-hover">
        免費開始
      </Link>
    </>
  );
}
