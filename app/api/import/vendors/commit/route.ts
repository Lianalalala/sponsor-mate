// 匯入廠商與聯絡方式：dryRun 算統計；正式送出時整批寫進①廠商。只開放公關長。
import { washingEndpoint } from "@/lib/washing/http";
import { commitVendorFile } from "@/lib/vendor-import/http";

export const POST = washingEndpoint((request, access) => commitVendorFile(request, access));
