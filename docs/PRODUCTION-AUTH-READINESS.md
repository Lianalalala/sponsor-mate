# 正式登入修復與驗收

本輪基底 main：`96e378a4e8f34511e5c4b066070c56674600faf0`。PR #20／#29／#32 均已合併。

## 本次能確認的事

- 公開正式 `/login` 顯示未設定，沒有 Google 登入按鈕；匿名 `/api/auth/get-session` 回503。這是必要設定檢查未通過，尚未到 Google callback 驗收。
- 本機無 Vercel CLI 或程序中的 Vercel Token，也沒有 Google Cloud／Neon Console 的可信設定讀取工具。無法知道五項中究竟哪一項缺少，不能用本機 `.env.local` 推論 Production 設定。
- 登入頁現在明確在 request time 判斷環境；Auth 回應 private/no-store，設定不完整與服務／資料庫失敗用不同固定代碼；不回傳變數值、Google回應、SQL或原始例外。Google登入與登出失敗會恢復按鈕並顯示可理解的訊息。
- 未改寫 Better Auth、未關閉 Session／角色檢查、未讀寫正式 Neon，也沒有 migration、seed、真實寄件或 Sheets 寫入。

## Liana 需要人工完成

1. [Vercel 專案環境變數](https://vercel.com/acme-b1f6/sponsor-mate/settings/environment-variables)：逐項確認 `BETTER_AUTH_SECRET`、`BETTER_AUTH_URL`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`DATABASE_URL` 已套用 **Production** 且不是空白。不要把值貼進Issue／Notion／聊天／測試產物。Secret沿用正確且足夠強的既有值，不為了診斷任意更換。`BETTER_AUTH_URL` 應為 `https://sponsor-mate.vercel.app`，不是localhost或Preview網址。
2. 變更後從 Deployments 重新部署最新 **Production**；環境變數變更不會更新既有部署。Preview Hobby額度限制已知，不當作本機程式錯誤，也不以Preview代替Production驗收。[Vercel 官方說明](https://vercel.com/docs/environment-variables)
3. Google Cloud → APIs & Services → Credentials → 對應的 OAuth Web client：確認 Authorized redirect URIs 有 `https://sponsor-mate.vercel.app/api/auth/callback/google`，Authorized JavaScript origins為正式origin。社團授權另需 `/api/club/connect/callback`；兩個流程不可混淆。Testing audience另確認登入者是允許的測試帳號。此處只核對程式要求，尚未讀到Console實際設定。[Better Auth Google設定](https://better-auth.com/docs/authentication/google)
4. Neon Console確認Production連線對應該Project的main branch，提供可共享的Project ID／Branch ID／Compute Endpoint ID作比對，不提供連線字串。開發Migration需另一個已確認、隔離的dev branch，不能只憑Endpoint名稱猜環境。
5. 確認Better Auth的 `user`、`session`、`account`、`verification` 四表及框架所需欄位／索引已存在。新增的 `scripts/auth-readiness.ts` 預設**不連線**，只輸出目前程序的五項存在性與布林檢查；不是Production遠端檢查。

```powershell
# 在操作者已確認且授權的環境執行；不會輸出環境變數值
node --env-file=.env.local scripts/auth-readiness.ts
# 只有已取得可信Console映射，才加下面的旗標；Endpoint ID不是密碼
node --env-file=.env.local scripts/auth-readiness.ts --check-database --expected-endpoint ep-已確認的端點
```

第二個命令會先比對端點，再以readonly transaction讀取四個表名的metadata，不讀Session／帳號資料列。`tables_present` 僅代表四表存在，不代表欄位／索引或登入已驗收。完整Schema應由現有 `scripts/db-migrate.ts` 的只讀計畫核對，不能直接帶 `--apply`；Production migration需要另外明確授權。

## 實際 E2E 門檻

設定完成且新Production部署成功後，以受控測試帳號驗收：

| 操作 | 成功條件 |
| --- | --- |
| 開啟登入頁 | 顯示Google按鈕，沒有AUTH_NOT_CONFIGURED |
| Google個人登入 | callback成功，Session使用HttpOnly／Secure Cookie，未申請Gmail／Drive範圍 |
| 重整與新頁面 | Session仍有效，後端角色／社團正確；不是client假身分 |
| 無社團／未邀請帳號 | 連接社團或聯絡公關長，不取得其他社團資料 |
| 公關長／組員 | 只能使用各自授權入口；①②③來自自己的Sheet |
| 登出／換帳號 | Session失效，重新開啟受保護頁回登入／引導；不顯示上一人資料 |
| 授權／DB異常 | 固定安全提示、無假零筆或假成功、無憑證／SQL洩漏 |

本機離線與匿名 HTTP／UI 檢查可先執行；真正Google、Session保存、正式角色與Sheet E2E仍標記「需要人工設定／尚未驗收」，不能因Build通過就寫成已修復正式登入。

本次獨立修復分支：全專案 1,168／1,168、TypeScript、Lint、Build 通過；新增 17 項離線測試。以無設定 Build 啟動兩個本機程序，分別驗證缺設定與執行時補足設定但離線 DB 無法使用的固定提示，確認不會將 Build 時缺設定結果凍結。隔離 headless Edge 確認安全錯誤 DOM；登入／登出按鈕使用 Mock Auth Client 測試，沒有假冒正式 Session，沒有真實 Google／Neon 請求。
