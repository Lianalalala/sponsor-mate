// ④回寫手動重試。流程在 lib/mail-send-store/http.ts。
import { writebackRetryHandler } from "@/lib/mail-send-store/http";

export const POST = writebackRetryHandler;
