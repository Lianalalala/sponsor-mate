// 匯入完成後回首頁的網址（M5）。首頁看到 from=import 會顯示「已匯入 N 家廠商」的訊息（B 線 M6）。純函式。

/** /dashboard?from=import&created=N；N 是這次新增的廠商家數（不是負數的整數） */
export function importDoneHref(created: number): string {
  const n = Number.isSafeInteger(created) && created > 0 ? created : 0;
  return `/dashboard?from=import&created=${n}`;
}
