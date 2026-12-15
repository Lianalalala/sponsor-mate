// 匯入舊資料：舊資料封存區的待處理狀況（疑似重複、整理失敗、舊版匯入留下的列）。只讀不寫，只開放公關長。

import { connection } from "next/server";

import { getDb } from "@/lib/db";
import { dbBatchStore } from "@/lib/import/batch-store";
import { openClubSheet } from "@/lib/import/club-sheet";
import { handlePending } from "@/lib/import/pending-http";
import { washingEndpoint } from "@/lib/washing/http";

const endpoint = washingEndpoint((request, access) =>
  handlePending(
    access,
    {
      openSheet: (user) => openClubSheet(user),
      createStore: (userId, clubId) => dbBatchStore(getDb(), userId, clubId),
    },
    new URL(request.url).searchParams.getAll("batch"),
  ),
);

export async function GET(request: Request) {
  // 每次都要讀最新的封存區：先告訴 Next 這是請求當下才執行的路由，build 時不要預先產生
  await connection();
  return endpoint(request);
}
