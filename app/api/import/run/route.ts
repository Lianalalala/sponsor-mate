// 匯入舊資料（/import）第 3 步：清洗一批列（瀏覽器每批約 50 列送來），只回傳結果，不寫入試算表。
// 只開放公關長：washingEndpoint 會先驗證 session 與角色，沒通過就不讀資料、不呼叫 AI。

import { runImportBatch } from "@/lib/import/wash-handlers";
import { washingEndpoint } from "@/lib/washing/http";

export const POST = washingEndpoint((request) => runImportBatch(request));
