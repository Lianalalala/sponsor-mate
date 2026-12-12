// 寄出一封已核准的邀約信。流程在 lib/mail-send-store/http.ts。
import { sendHandler } from "@/lib/mail-send-store/http";

export const POST = sendHandler;
