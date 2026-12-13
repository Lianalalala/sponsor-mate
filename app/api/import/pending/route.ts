// 匯入舊資料：舊資料封存區的待處理狀況（疑似重複、整理失敗、舊版匯入留下的列）。只讀不寫，只開放公關長。

import { getDb } from "@/lib/db";
import { dbBatchStore } from "@/lib/import/batch-store";
import { openClubSheet } from "@/lib/import/club-sheet";
import { handlePending } from "@/lib/import/pending-http";
import { washingEndpoint } from "@/lib/washing/http";

export const GET = washingEndpoint((_request, access) =>
  handlePending(access, {
    openSheet: (user) => openClubSheet(user),
    createStore: (userId, clubId) => dbBatchStore(getDb(), userId, clubId),
  }),
);
