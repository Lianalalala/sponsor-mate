// 建立活動表單與 Agent 建立活動卡片共用的前端檢查（12/13）。純函式，瀏覽器和伺服器都能用。
// 真正的規則仍以伺服器端 validateEventInput（input.ts）為準，這裡只是讓畫面先擋住、先提示。

/**
 * 瀏覽器送出的企劃書上限。Vercel Function 的 request body 上限是 4.5 MB（含 multipart 外框），
 * 所以前端先擋 4 MB；伺服器端 PROPOSAL_MAX_BYTES（10 MB）的檢查保留。
 */
export const PROPOSAL_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
export const PROPOSAL_TOO_LARGE = "企劃書超過 4 MB，請先壓縮 PDF 再上傳。";

export interface EventFormValues {
  name: string;
  date: string;
  deadline: string;
}

export type RequiredField = "name" | "date";
export const REQUIRED_LABELS: Record<RequiredField, string> = { name: "活動名稱", date: "活動日期" };

/** 還沒填的必填欄位（活動名稱、活動日期）；不是空的就不能按「建立活動」 */
export function missingRequired(values: EventFormValues): RequiredField[] {
  const missing: RequiredField[] = [];
  if (!values.name.trim()) missing.push("name");
  if (!values.date.trim()) missing.push("date");
  return missing;
}

/** 招商截止日不是必填；沒填只提醒（過了截止日就不再建議催信） */
export const needsDeadlineHint = (values: EventFormValues) => !values.deadline.trim();

/** 上傳前檢查檔案大小，超過回傳要顯示的訊息 */
export const proposalSizeError = (size: number) => (size > PROPOSAL_UPLOAD_MAX_BYTES ? PROPOSAL_TOO_LARGE : null);
