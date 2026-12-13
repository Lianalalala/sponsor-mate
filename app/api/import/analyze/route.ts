// 匯入舊資料（/import）第 2 步：讀檔，提出欄位對應（AI 建議＋程式驗證格式，D-041）。
// 只開放公關長：washingEndpoint 會先驗證 session 與角色，沒通過就不讀檔、不呼叫 AI。

import { analyzeImport } from "@/lib/import/wash-handlers";
import { washingEndpoint } from "@/lib/washing/http";

export const POST = washingEndpoint((request) => analyzeImport(request));
