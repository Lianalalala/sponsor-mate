// 退回原因的整理（M9）。純函式。

export const MAX_REJECT_NOTE = 200;

/** 退回原因：一句話、不能空白、去掉換行與控制字元 */
export function cleanRejectNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  return text && text.length <= MAX_REJECT_NOTE ? text : null;
}
