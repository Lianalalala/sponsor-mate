// 側邊欄底部「開始設定」清單（M1 P1，B 線接資料）：建立活動、匯入舊資料、邀請組員、寄出第一封邀約信。純函式。
// 全部完成就不顯示（回傳 null）；只有公關長會看到。

export interface SetupFacts {
  activeEvents: number;
  vendors: number;
  importSkipped: boolean;
  members: number;
  sentMails: number;
}

export interface SetupItem {
  label: string;
  done: boolean;
  href: string;
}

export function setupChecklist(facts: SetupFacts): { items: SetupItem[] } | null {
  const items: SetupItem[] = [
    { label: "建立活動", done: facts.activeEvents > 0, href: "/dashboard?ask=" + encodeURIComponent("我要建立活動") },
    { label: "匯入舊資料", done: facts.vendors > 0 || facts.importSkipped, href: "/import" },
    { label: "邀請組員", done: facts.members > 1, href: "/members" },
    { label: "寄出第一封邀約信", done: facts.sentMails > 0, href: "/tasks" },
  ];
  return items.every((i) => i.done) ? null : { items };
}
