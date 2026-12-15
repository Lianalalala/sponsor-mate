// 從待辦／廠商頁「請 Agent 擬稿」帶到首頁時自動送出的那句話（M8）。純函式。
// 首頁讀 ?ask=…，只接受這裡產生的格式長度範圍內的文字，送出一次後就從網址拿掉。

export const MAX_ASK_LENGTH = 200;

export function draftRequest(vendorName: string, eventName: string): string {
  return `幫我寫給${vendorName.trim()}的${eventName.trim()}邀約信`;
}

/** 網址上的 ask：一般文字、去頭尾空白、限制長度；不是字串或空白就回傳 null */
export function askFromQuery(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/gu, " ").trim();
  if (!text || text.length > MAX_ASK_LENGTH) return null;
  return text;
}
