import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";

import { CLUB_NAME_MAX_LENGTH } from "@/lib/club-name";
import { connectedClubSummary } from "@/lib/club-connect/complete";
import { connectNotice } from "@/lib/club-connect/messages";
import { getCurrentUser, importAccessFor } from "@/lib/current-member";
import { getDb } from "@/lib/db";
import { provisionNotice, spreadsheetPanel, type SpreadsheetPanel } from "@/lib/provisioning/messages";
import { dbProvisioningStore } from "@/lib/provisioning/store";

// 首頁的功能入口依角色顯示。只隱藏入口不算權限控管：
// /import 頁面和 /api/import/*、/api/club/connect/*、/api/club/spreadsheet 在伺服器端都會再檢查一次。
async function Entries({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const [user, params] = await Promise.all([getCurrentUser(await headers()), searchParams]);
  // 只認得固定的代碼，網址上的其他內容不會顯示在畫面上。
  // 社團名稱和社團帳號依登入者自己的社團ID 查資料庫，不從網址拿；查不到就用原本的通用訊息
  const club =
    params.connect === "ok" && user?.clubId
      ? await connectedClubSummary(getDb(), user.clubId).catch(() => null)
      : null;
  const notice = connectNotice(params, club) ?? provisionNotice(params);
  // 社團資料庫的狀態也是依登入者自己的社團查資料庫（讀取時會再確認是公關長）；讀不到就不顯示這一塊
  const panel =
    user?.role === "pr_lead" && user.clubId
      ? await dbProvisioningStore(getDb(), user.id)
          .readState(user.clubId)
          .then((state) => (state ? spreadsheetPanel(state) : null))
          .catch(() => null)
      : null;

  return (
    <>
      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`mt-6 border-l-4 bg-white px-4 py-3 ${NOTICE_BORDER[notice.kind]}`}
        >
          {notice.message}
        </p>
      )}
      {!user ? (
        <p className="mt-6">
          請先 <Link href="/login" className="font-medium text-[#0F5C73] underline">登入</Link>。
        </p>
      ) : !user.role ? (
        <ConnectClub email={user.email} />
      ) : (
        <ul className="mt-6 space-y-3">
          {panel && (
            <li>
              <ClubSpreadsheet panel={panel} />
            </li>
          )}
          <li>
            {user.role === "pr_lead" ? (
              <Link
                href="/dashboard"
                className="block rounded border border-[#B9D3DA] bg-white px-4 py-3 hover:border-[#0F5C73]"
              >
                <span className="font-medium">公關長首頁</span>
                <span className="mt-1 block text-sm text-[#46636D]">
                  待審的信、結果不明的寄送、新廠商提案，和接下來兩週的事
                </span>
              </Link>
            ) : (
              <Link
                href="/work"
                className="block rounded border border-[#B9D3DA] bg-white px-4 py-3 hover:border-[#0F5C73]"
              >
                <span className="font-medium">我的工作</span>
                <span className="mt-1 block text-sm text-[#46636D]">
                  今天的待辦、負責的廠商，和幫你準備信件的公關小幫手
                </span>
              </Link>
            )}
          </li>
          {importAccessFor(user).allowed && (
            <li>
              <Link
                href="/import"
                className="block rounded border border-[#B9D3DA] bg-white px-4 py-3 hover:border-[#0F5C73]"
              >
                <span className="font-medium">匯入舊資料</span>
                <span className="mt-1 block text-sm text-[#46636D]">
                  上傳舊的 Excel／CSV，整理成資料表的格式並逐筆確認
                </span>
              </Link>
            </li>
          )}
          <li className="text-sm text-[#46636D]">
            已登入 {user.email}（<Link href="/login" className="underline">帳號</Link>）
          </li>
        </ul>
      )}
    </>
  );
}

const NOTICE_BORDER = {
  success: "border-[#2E7D32]",
  info: "border-[#B26A00]",
  error: "border-[#B3261E]",
} as const;

/**
 * 公關長的「社團資料庫」：在社團帳號的 Google 雲端硬碟建立招商用的試算表（一個社團只會有一份）。
 * 按鈕只是入口，真正的權限檢查、防止重複建立都在 /api/club/spreadsheet 和資料庫裡。
 */
function ClubSpreadsheet({ panel }: { panel: SpreadsheetPanel }) {
  const box = "rounded border border-[#B9D3DA] bg-white px-4 py-3";
  if (panel.kind === "ready") {
    return (
      <a href={panel.url} target="_blank" rel="noopener noreferrer" className={`block ${box} hover:border-[#0F5C73]`}>
        <span className="font-medium">開啟社團資料庫</span>
        <span className="mt-1 block text-sm text-[#46636D]">
          Google 試算表，存在社團帳號的雲端硬碟（另開分頁）。匯入舊資料完成前，請不要手動修改這份試算表。
        </span>
      </a>
    );
  }
  if (panel.kind !== "can_create") {
    return (
      <div className={box}>
        <span className="font-medium">社團資料庫</span>
        <span className="mt-1 block text-sm text-[#46636D]">
          {panel.kind === "in_progress"
            ? "正在建立中，請過一分鐘後重新整理這個頁面。"
            : "上次建立時發生狀況，已暫停。請先看看社團雲端硬碟裡有沒有新的試算表（不要刪除），再聯絡專案開發者核對。"}
        </span>
      </div>
    );
  }
  return (
    <form method="post" action="/api/club/spreadsheet" className={`space-y-3 ${box}`}>
      <h2 className="font-medium">建立社團資料庫</h2>
      <p className="text-sm text-[#46636D]">
        在社團帳號的 Google 雲端硬碟建立一份試算表，之後的廠商名單和寄信紀錄都存在這裡。
        一個社團只會建立一份；按下後約需數秒，請等頁面跳轉，不用重按。
      </p>
      <button
        type="submit"
        className="rounded-md bg-[#0F5C73] px-5 py-2.5 font-medium text-white hover:bg-[#0B4A5D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C73]"
      >
        建立資料庫
      </button>
    </form>
  );
}

/** 已登入、但還不在任何社團的人：可以用社團 Google 帳號連接系統，完成後成為公關長（D-020） */
function ConnectClub({ email }: { email: string }) {
  return (
    <div className="mt-6 space-y-4">
      <p>
        {email} 還不在任何社團的成員名單裡。如果你是組員，請公關長把你加進名單。
      </p>
      <form
        method="post"
        action="/api/club/connect/start"
        className="space-y-3 rounded border border-[#B9D3DA] bg-white px-4 py-4"
      >
        <h2 className="font-medium">我是公關長：連接社團帳號</h2>
        <p className="text-sm text-[#46636D]">
          用社團的 Google 帳號授權「寄信」和「在社團雲端硬碟建立試算表」。
          按下按鈕後 Google 會請你選帳號，請選<strong>社團的</strong>帳號，不是你的個人帳號。
          完成後你會成為這個社團的公關長。
        </p>
        <label className="block">
          <span className="text-sm font-medium">社團名稱</span>
          <input
            name="clubName"
            required
            maxLength={CLUB_NAME_MAX_LENGTH}
            placeholder="例如：台大熱舞社"
            className="mt-1 block w-full rounded border border-[#B9D3DA] px-3 py-2"
          />
        </label>
        <button
          type="submit"
          className="rounded-md bg-[#0F5C73] px-5 py-2.5 font-medium text-white hover:bg-[#0B4A5D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C73]"
        >
          連接社團帳號
        </button>
      </form>
      <p className="text-sm text-[#46636D]">
        <Link href="/login" className="underline">帳號／登出</Link>
      </p>
    </div>
  );
}

export default function Home(props: PageProps<"/">) {
  return (
    <main className="min-h-screen bg-[#EAF3F5] px-4 py-16 text-[#14323C] sm:py-24">
      <div className="mx-auto max-w-md">
        <h1 className="text-3xl font-semibold">Sponsor Mate</h1>
        <p className="mt-2 text-[#46636D]">社團公關部的招商小幫手。</p>
        <Suspense fallback={<p className="mt-6 text-[#46636D]">正在確認登入狀態…</p>}>
          <Entries searchParams={props.searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
