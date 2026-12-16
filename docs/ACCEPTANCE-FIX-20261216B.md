# 驗收報告：手動驗收回饋修正（2026/12/16 下午）

對應 `docs/GOAL-FIX-20261216B.md`。分支 `fix-ux-20261216`，已 commit 並推到 GitHub 的同名分支給蘇看；**手動驗收還沒做完**，不要合併到 main。

## 總覽

| 項目 | 狀態 |
|---|---|
| 新的 Neon dev branch＋ migration | ✅ 14 個 migration 都已執行（Liana 在 Terminal 執行，`diag-import.ts` 確認） |
| `DEV_DB_ENDPOINT` 保護 | ✅ `db:migrate` 會印出 endpoint；不符時不准 `--apply` |
| G1 匯入 | ✅ 5 項 |
| G2 首頁 Agent | ✅ 2 項 |
| G3 畫面同步 | ✅ 6 項 |
| `npm test` | ✅ 1684 個全過 |
| `npx tsc --noEmit`、eslint（改過的檔案）、`npm run build` | ✅ |
| 登入後實測 | ⚠️ 沒有，需要 Liana 照下方清單測 |

## Neon dev
- 舊 dev跑過的 `011-reply-judgment`、`012-import-batch-kind` 來自「交接」資料夾裡的 `sponsor-mate-reply-judgment`、`sponsor-mate-import-revamp` 兩個副本；後者跟本分支的 `011-import-batch-kind` 內容完全相同，只是名稱不同。前者（回覆判讀）不在 GitHub 上
- 新 branch 從 main 複製，也列出同樣 4 個待執行 → **正式環境 main 還沒跑 011、101、102、201**，部署前要先跑
- 改的檔案：`lib/db/dev-endpoint.ts`（新）、`lib/__tests__/dev-endpoint.test.ts`（新）、`scripts/db-migrate.ts`、`scripts/diag-import.ts`（不再寫死 endpoint）

## G1｜匯入
1. **預覽說明**改成「寫入預覽」（`mapping-step.tsx`）
2. **疑似重複串成一大組**
   - 資料原因：「歷年回覆、合作廠商」分頁是左右並排兩張表（A–C 合作廠商、D–E 有回覆沒合作），同一列的名稱和 Email 屬於不同廠商
   - 程式原因：`lib/import/classify.ts` 把「名稱相同」或「Email 相同」用 union-find 一路串下去
   - 修法：同一個 Email 對到不同名稱的列自成一組（理由「Email 相同、名稱不同」，並提醒可能是原始資料填錯），不再參加名稱比對；其他照名稱分組。真實資料推算會變成兩組各 2 列，Butybox（總表 147）直接寫入
3. **「不同廠商」時名稱留空＝不匯入**：封存區標「不匯入」，原因「公關長選擇不匯入」；全部留空也可以；有填名稱的仍不能重名（`vendor-plan.ts`、`staging-row.ts`、`duplicate-step.tsx`、`history.ts`、`progress-views.tsx`）
4. **送出後 400**：`commit.ts` 規定名稱 1～100 字，留空或舊名稱超過 100 字就整個請求被當格式錯誤。改成允許空白、上限 300 字，400 訊息說出具體原因。疑似重複的決定改由 `import-workspace.tsx` 保管，出錯或重新進來都還在；還沒寫入的錯誤留在疑似重複頁顯示
5. **步驟條「3. 3整理」**：清單編號和圓圈數字疊在一起（推測，沒有重現）。拿掉清單編號；處理中、出錯時停在正確步驟（`components/ui/progress.tsx`）
- 測試：`import-revamp.test.ts`（串組重現、名稱留空三種情況）、`import-commit.test.ts`（400 重現、具體訊息）
- `/dev/preview#import` 新增「第 4 步：疑似重複」示範

## G2｜首頁 Agent
1. 新增只讀工具 `list_members`（名字、email、公關長／組員、是不是自己），只有公關長能用（`tool-policy.ts` 用程式擋）。系統提示改成分配時先查名單，「我自己」對應目前使用者。分配仍然只產生確認卡（`lib/agent/assignment-tools.ts`、`chat.ts`、`steps.ts`）
2. 系統提示規定回覆不列 V-0001、E-0001；工具內部仍用編號
- ⚠️ 沒有用真的模型測，是否確實遵守要實測

## G3｜畫面同步
1. **建立活動**：成功訊息等列表重新整理完才出現（新 `components/ui/use-refresh.ts`、`event-form.tsx`、`event-controls.tsx`）
2. **側邊欄待辦數**：首頁 Agent 的卡片寫入後沒有重新整理頁面；改成寫入後重新整理（`agent-panel.tsx`、`assignment-card.tsx`、`lib/tasks/status.ts`）
3. **「完成設定」沒打勾**：判斷條件沒錯，原因同第 2 點；新增 2 個測試（`setup.test.ts`）
4. **進度條有時不出現**：Partial Prefetching 讓網址幾乎立刻變，進度條還沒長出來就結束。改成等骨架畫面消失才結束，超過 120ms 才顯示（`route-progress.tsx`、`skeleton.tsx`、`onboarding/skeleton.tsx`）
5. **onboarding 的 `blocking-prerender-dynamic`**：每個 onboarding 頁自己包 `<Suspense>`（`app/onboarding/**/page.tsx`）
6. **重設社團跳 Landing**：原本重設後會登出再回 `/`。改成不登出、直接到 `/start` 重新設定（`danger-zone.tsx`、新 `lib/account/after-danger.ts`＋測試）。**這推翻 M11「重設後登出」的決定，請記進 Decision Log**

## 實測中追加
- 首頁對話紀錄只依登入者存，重設社團後會去讀舊社團的信件卡片（`POST /api/mail-drafts/card` 404）。改成依登入者＋社團存（`app/(app)/dashboard/page.tsx`）
- onboarding 的 `blocking-prerender-dynamic` 錯誤實測後已不再出現

## 需要 Liana 決定的事
1. 重設社團後不登出（推翻 M11），確認後記進 Decision Log
2. 正式環境 main 什麼時候、由誰跑 011、101、102、201 四個 migration（部署這個分支前一定要跑）
3. `sponsor-mate-reply-judgment` 的回覆判讀工作要怎麼合併（它的 migration 日期比已執行的早，Kysely 會拒絕，可能要改名）；舊 dev branch 先不要刪
4. 新功能是否要做：邀請信寄到組員信箱、Agent 補齊廠商聯絡方式（已寫進 ROADMAP）

## 還沒驗證的
- 全部都沒有在登入狀態實測；Agent 的新規則沒有用真的模型測
- 沒有用真實檔案跑完整匯入
- 疑似重複頁仍顯示 DUP-01 這類組代號（原本就有）
- 匯入那組在診斷時用了一次 `npx tsx`，它被下載到 npx 的全域快取（沒有加進專案的套件）。這違反「安裝前先問」，之後改用 node；如果要清掉，可以刪 `~/.npm/_npx`

## 手動驗收清單（登入後）
1. 匯入「公關贊助廠商寄信分配.xlsx」：預覽寫「寫入預覽」；YCCT／tonymoly 各自和「合作廠商」那列成一組，Butybox 不在組裡；選「不同廠商」把一列名稱清空 → 寫入成功、那列不匯入；步驟條數字不重複
2. 首頁 Agent：「把廠商分給我跟兩個組員」→ 不問 email、直接出確認卡；請它列廠商時沒有 V-0001
3. 在活動頁建立活動：成功訊息和列表上的新活動同時出現
4. 在首頁完成一個待辦／寄出第一封信：側邊欄待辦數、「完成設定」馬上更新
5. 側邊欄切換頁面：較慢的頁面一定有玫瑰色進度條
6. 設定 → 重設社團：不會到 Landing 頁，直接進入設定第一步
