/** 合併 className（略過 false／undefined）。不裝 clsx，這樣就夠用。 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
