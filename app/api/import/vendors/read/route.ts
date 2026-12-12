// 匯入廠商與聯絡方式：讀檔、猜欄位對應（不寫入）。只開放公關長。
import { washingEndpoint } from "@/lib/washing/http";
import { readVendorFile } from "@/lib/vendor-import/http";

export const POST = washingEndpoint(readVendorFile);
