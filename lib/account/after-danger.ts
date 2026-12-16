// 設定頁「危險區域」完成後要去哪裡（12/16 G3）。純函式。
// - 重設社團：Google 帳號與登入都還在（只刪社團資料），不登出，直接帶到 /start，
//   由 onboarding 決定從哪一步開始（個人資料也被刪了，通常是「個人資料」），不回 Landing 頁。
// - 刪除帳號：登入帳號已經刪掉（伺服器也清了 cookie），回 Landing 頁。

export type DangerDone = "club_reset" | "account_deleted";

export function pathAfterDanger(done: DangerDone): string {
  return done === "club_reset" ? "/start" : "/";
}
