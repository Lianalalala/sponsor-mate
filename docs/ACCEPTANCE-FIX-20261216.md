# 驗收報告：驗收後修正（2026/12/16）

> 依 `docs/GOAL-FIX-20261216.md` 執行。分支 `fix-ux-20261216`（從 `ux-flow-revamp-20261215` 開出），每個 Milestone 本機 commit 一次，沒有 push。

## F0｜基準

- 分支 `fix-ux-20261216` 已建立
- 基準：`npm test` 1616 個測試全過、`npx tsc --noEmit` 沒有錯誤

## F1｜匯入卡住

### 根本原因（用 `scripts/diag-import.ts` 只讀查 Neon dev，12/16）
- 連線前確認 `DATABASE_URL` 的 host 是 `ep-tiny-resonance-bb7h0m6w`（repo 裡 `scripts/dev-reset-seeded-club.ts` 記錄的 Neon dev endpoint），整段在 `BEGIN READ ONLY … ROLLBACK` 裡，只有 SELECT，不印 email／token／連線字串。
- **`import_batch` 一筆紀錄都沒有** → 這次其實沒有保留任何批次、也沒有寫進任何資料。資料沒有不見，是根本沒寫進去。
- Neon dev **沒跑 `2026-12-16-101-import-batch-meta`**，`import_batch` 沒有 `source_name`、`result_counts`。新版保留批次的 INSERT 帶了 `source_name` → Postgres 回「欄位不存在」→ `/api/import/commit` 的 catch 回 500 `unexpected` → 前端 `client-result.ts` 把「已送出、5xx」一律判成「需要核對」，顯示「本頁不會解除保留」，而且這個畫面沒有任何按鈕。
- 不是 `markNeedsReview` 觸發的（`commit.ts` 呼叫 `markNeedsReview` 的地方都在保留成功之後；資料庫裡沒有批次，代表根本沒走到那裡）。
- 分多批寫入（`uploadChunks`、`nextBatchId`）：第一批完成時狀態是 `completed`，第二批不會被當成 `busy`；只有第一批中斷時第二批才會 `busy`，這是正確行為。但前端以前把 `busy`／`already_done` 一律顯示成「需要核對」，已修正。
- **另一個更大的問題**：Neon dev 的 migration 紀錄有兩個這個 repo 任何分支都沒有的名稱：`2026-12-13-011-reply-judgment`、`2026-12-15-012-import-batch-kind`（`kind`、`column_mapping` 欄位與 trigger 已存在，內容看起來等同程式的 `2026-12-13-011-import-batch-kind`；另有 `reply_judgment` 表）。Kysely 遇到「資料庫跑過、程式沒有」的 migration 會拒絕執行，所以**目前在這個分支跑 `npm run db:migrate -- --apply` 會失敗**。見「需要 Liana 決定的事」。

### 修法
- `lib/import/schema-check.ts`：檢查匯入需要的欄位（`import_batch.kind/column_mapping/source_name/result_counts`、`club.import_skipped_at`）。檢查欄位而不是 migration 名稱，因為名稱可能對不上。
  - 匯入頁一打開就檢查，缺了顯示「系統資料庫需要更新，請專案開發者執行 `npm run db:migrate -- --apply`」，不顯示上傳區。
  - `/api/import/commit` 在讀表、保留批次**之前**檢查，缺了回 503 `schema_outdated`。
- 保留批次本身失敗（資料庫錯誤）→ 回 503 `reserve_failed`「這批還沒有寫入」（交易整個取消，什麼都沒保留）。前端把這兩個代碼當成「還沒寫入」，不再說需要核對。
- `scripts/db-migrate.ts`：資料庫有「程式沒有的 migration」時，列出名稱、說明原因並停止（以前只印「執行失敗（Error）」）。這次沒有權限實際跑 dry-run 驗證，⚠️ 請 Liana 跑 `npm run db:migrate`（不加 `--apply`）確認訊息。
- 頁面永遠可以操作：
  - 有寫入中／待核對的批次時，上方顯示狀態卡（`batch-status-card.tsx`），兩個分頁都看得到；下面照樣可以看紀錄。上傳區換成一句「先處理上方這一批，核對完就可以繼續匯入」。
  - 「核對這一批」→ `POST /api/import/verify`（`lib/import/verify.ts`）：伺服器重新讀廠商名單與舊資料封存區，用「資料來源＝Excel 匯入｜批次編號」「匯入批次＝批次編號」計數。
    - 一列都沒寫 → 解除（`verified_nothing_written`），畫面「這批沒有寫進任何資料，可以重新匯入」＋「重新匯入」
    - 全部寫進去 → 解除並記 `verified_all_written`，紀錄分頁顯示「完成」
    - 只寫進一部分 → 不改狀態，顯示已寫入幾家、封存區還差幾列，兩個選項：「補寫剩下的」（`verified_partial_resume`，回上傳頁選同一份檔案，伺服器跳過那一批已寫入的同名廠商）、「保留現狀並解除」（`verified_partial_kept`）
    - 讀不到試算表 → 說明原因＋「稍後再試」，不改狀態；寫入中未滿 10 分鐘 → 「請 N 分鐘後再核對」，不改狀態
    - 只有公關長能核對（伺服器檢查）；選項過期（重新讀表結果不同）就不解除
  - 錯誤畫面一律有「回到開頭」；待核對時自動重新讀頁面，讓狀態卡出現。
- 訊息改寫：拿掉「本頁不會解除保留」「請聯絡專案開發者核對」，改成說明發生什麼事、資料在哪、下一步按什麼。`busy`、`already_done` 各有自己的說法。

### 驗收點
- ✅ 根本原因與修法如上；重現測試：`lib/__tests__/import-commit.test.ts`「重現：資料庫少了 source_name 欄位…」
- ✅ 缺 migration 在保留批次前擋下（同檔「缺 migration：在讀表、保留批次之前就擋下」，確認沒讀表、沒保留）
- ✅ 核對三種結果、非公關長不能核對、讀不到表不改狀態、未滿 10 分鐘不改狀態：`lib/__tests__/import-verify.test.ts`（14 個）
- ✅ `busy`、`already_done` 訊息不是「需要核對」：`lib/__tests__/import-client-result.test.ts`
- ⚠️ 有待核對批次時頁面可操作：程式上狀態卡與紀錄分頁並存、錯誤畫面有按鈕；沒有用真的登入帳號在瀏覽器實測（dev 資料庫目前沒有待核對的批次），截圖用 `/dev/preview` 示範
- ✅ `grep -rn "不會解除保留" app lib components` → 0

## F2｜匯入流程再簡化

### 改了什麼
- **上傳頁不談欄位**：拿掉「只要確認廠商名稱、聯絡方式、備註……」那段，只留「上傳舊的招商名單（.xlsx、.csv）」與檔案限制。
- **確認欄位只有一頁**（`mapping-step.tsx` 重寫）：所有分頁／檔案一頁看完。欄位名稱相同的合成一組、共用一組「廠商名稱・聯絡方式・備註」；欄位不同的組分段顯示。每個分頁有「要匯入」勾選框，名稱含 example／範例／說明等、或只有 2 列以下資料的分頁預設不勾並寫出原因（全部都像範例時全部勾）。一個按鈕「確認，開始整理」。規則在 `lib/import/sheet-groups.ts`（純函式）。
- **預覽標清楚**：放在虛線外框、不同底色的區塊，標題「預覽：前 3 列會這樣寫進廠商名單」＋「只是示意，還沒有寫入」。
- **等待頁不顯示批次**：只有「已整理 150／396 列」、進度條、預估剩餘時間。整理失敗改成「有 12 列沒整理好（第 101–112 列）」，按鈕「重試這 12 列」（內部照樣每批 50 列）。
- **上一步**：
  - 確認欄位頁 →「上一步」回上傳頁換檔案
  - 整理中 →「取消」：還沒開始寫入就停下剩下的批次、回到確認欄位；開始寫入後按鈕停用，並寫「已經開始寫入社團資料庫，不能取消」
  - 整理失敗頁 →「上一步」回確認欄位（還沒寫入）
  - 疑似重複頁 →「上一步」回整理結果摘要（不重做已寫入的部分）
  - 進度條（`Stepper` 加了選用的 `onSelect`）：還沒開始寫入時，「上傳檔案」「確認欄位」可以點回去
  - 結果頁沒有上一步：已經寫入完成，回去也不能取消；頁面上有「回首頁」「看廠商名單」
- **步驟名稱**：上傳檔案 → 確認欄位 → 整理 → 完成；疑似重複只在有的時候出現。

### 驗收點
- ✅ 2 個分頁時確認欄位只有一頁；範例分頁預設不勾並寫出原因（測試 `lib/import/__tests__/sheet-groups.test.ts`；`/dev/preview` 示範 3 個分頁含 example）
- ✅ 上傳頁沒有欄位相關說明
- ✅ 預覽有「預覽」標題，外框與底色跟設定區塊分開
- ✅ `grep -rn "每批 50" app components` → 0
- ✅ 每一步都有「上一步」或「取消」，或寫出為什麼不能回去
- ✅ 欄位分組、範例分頁判斷、失敗列的說法、取消（`runBatches` 的 `shouldStop`）都是純函式並有測試
- ⚠️ 沒有用「公關贊助廠商寄信分配.xlsx」實際上傳測試（需要登入與真的社團資料庫），請 Liana 在手動驗收時確認
