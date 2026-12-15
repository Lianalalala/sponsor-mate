# 驗收報告：驗收後修正（2026/12/16）

> 依 `docs/GOAL-FIX-20261216.md` 執行。分支 `fix-ux-20261216`（從 `ux-flow-revamp-20261215` 開出），每個 Milestone 本機 commit 一次，沒有 push。
> F3、F4、F5 由 subagent 各自在 worktree＋分支（`fix-f3`、`fix-f4`、`fix-f5`）並行做，F6 合併回 `fix-ux-20261216`，沒有衝突。

## 總覽

| Milestone | 狀態 | Commit | 說明 |
|---|---|---|---|
| F0 準備 | ✅ | `90dacbb` | 基準：1616 測試全過、tsc 無錯 |
| F1 匯入卡住 | ✅（⚠️ 1 項待實測） | `c29ce67` | 根本原因：Neon dev 缺 migration，保留批次失敗被誤判成「需要核對」；加欄位檢查、核對這一批、頁面不鎖死 |
| F2 匯入流程簡化 | ✅（⚠️ 1 項待實測） | `607e8b1` | 確認欄位一頁看完、範例分頁不勾、預覽標示、等待頁不提批次、每步可回上一步 |
| F3 頁面轉場 | ✅ | `19c064c`（merge `3ad155c`） | 不經過 `/`、proxy 轉舊網址、onboarding 骨架、換頁進度條、按鈕立刻有載入狀態 |
| F4 活動表單 | ✅ | `169ab8e`（merge `d9ab3e9`） | 活動頁與 Agent 卡片共用 `EventForm`，簡介／合作需求可改，以使用者送出的為準 |
| F5 成員與權限 | ✅ | `e6bd8c5`（merge `60dbf8d`） | 刪文案、「組員可以新增廠商」即將推出、`docs/ROADMAP.md` |
| F6 總驗收 | ✅（⚠️ lint 見下） | 見最後一個 commit | 完整檢查、`/dev/preview` 更新、截圖 |

## 檢查結果（F6，合併後）
- `npm test`：**1662 個測試全過**（基準 1616，新增 46）
- `npx tsc --noEmit`：沒有錯誤
- `npm run build`：成功
- `npm run lint`：commit 裡的程式全部通過；⚠️ 唯一的錯誤在 `scripts/diag-club-token.ts`（12/11 留下的**未追蹤**檔案，不在任何 commit 裡，`any` 型別）。要嘛刪掉、要嘛之後修，這次沒動它
- `/?connect=ok` → 307 `/start?connect=ok`；`/?sheet=ready` → 307 `/onboarding/database?sheet=ready`；`/` → 200（dev server 實測）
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

## F3｜頁面轉場順暢（subagent，`fix-f3`）

- 連接社團帳號、建立資料庫完成後直接導到 `/start?connect=ok`、`/onboarding/club?connect_error=…`、`/onboarding/database?sheet=…`（規則在 `lib/onboarding/result-redirect.ts`，純函式）。不再經過 `/`。
- 舊網址 `/?connect=`、`/?connect_error=`、`/?sheet=`、`/?sheet_error=` 由 `proxy.ts`（`lib/proxy-rules.ts` 的 `proxyRedirect`）在畫面渲染前轉址；Landing 頁拿掉自己轉址的程式。
- `/start` 等待畫面、`app/onboarding/loading.tsx`、onboarding layout 的 fallback 都用 `components/onboarding/skeleton.tsx`（跟 OnboardingShell 同版型）。
- 全站換頁進度條 `components/ui/route-progress.tsx`（玫瑰色 token、沒有新套件），掛在 `app/layout.tsx`。
- 連結載入狀態用 `useLinkStatus`（`components/ui/link-pending.tsx`）；`ButtonLink` 內建；側邊欄每個連結都有。`/import` 維持不預載（原因寫在註解），點下去有轉圈＋進度條＋骨架。
- 原生表單送出用 `NativeForm`／`SubmitButton`（`useFormStatus`）。
- `loading.tsx` 骨架對齊真正頁面的頁首與寬度（settings、tasks、dashboard、members、mail；F6 補上 import 的 `actions={false}`）。

**檢查過的按鈕**：onboarding 的繼續／確認，下一步／邀請並完成／連接社團帳號（送出後「正在前往 Google…」）／建立資料庫（「建立中…」）／下一步／用這個帳號繼續／開始匯入／稍後再匯入／稍後再邀請／上一步／Google 登入、換一個帳號；寄信的核准並寄出／寄出／送公關長審核／儲存／退回；分配的確認分配／全部確認；邀約信工作台的寫邀約信／核准這一封／寄出這一封／儲存修改／補寫往來紀錄；活動頁「建立活動」；廠商頁活動選單；⌘K、快捷鍵、登出、帳號選單、重設／刪除帳號；F6 補上：成員「移除」改 `SubmitButton`、匯入「沒有舊資料，略過」的 `router.push` 包進 `startTransition`。

**驗收點**
- ✅ 測試：連接社團帳號、建立資料庫完成後的導向網址都不是 `/`（`lib/__tests__` 的 club-connect、provisioning flow 測試）
- ✅ `proxy.ts` 處理舊網址，Landing 不再自己轉址（proxy-rules 測試＋上面的 curl）
- ✅ `app/onboarding/loading.tsx` 存在；`/start` 的等待畫面是 onboarding 骨架
- ✅ `grep -rnE '<a [^>]*href="/' app components`（`/dev` 除外）→ 0；`router.push／replace` 全部在 `startTransition` 裡（同一行或多行區塊，共 9 處）
- ✅ 有全站換頁進度條；按鈕清單如上
- ⚠️ 沒做：三個原生 GET 表單（廠商工作台「套用篩選」、「重新載入工作首頁」、compose 頁「套用選擇並產生公版」）仍是整頁重新載入；compose 頁有測試直接 render、限制 import，這次沒動
- ⚠️ 進度條與骨架沒有用真的登入帳號在瀏覽器看過（需要登入），請 Liana 手動驗收

## F4｜建立活動：簡介與合作需求可以編輯（subagent，`fix-f4`）

- 共用元件 `components/events/event-form.tsx`：活動頁（`event-controls.tsx`）和首頁 Agent 卡片（`create-event-card.tsx`）都用它。「活動簡介」「合作需求」是 Textarea，標示「AI 從企劃書整理，可以修改」；AI 沒讀到就是空的、可以自己填。
- 前端送 `briefEdited`（`"true"`／`"false"`）。伺服器（`lib/events/create-http.ts`，`createEventHandler` 交給它）：使用者動過就照送出的寫（清空也照寫空的，不呼叫 AI）；沒動過且兩欄都空才請 AI 重讀；其他值回 400。
- 編輯既有活動的表單本來就能改這兩欄，補上同樣的提示。

**驗收點**
- ✅ 活動頁和 Agent 卡片用同一個表單元件（`/dev/preview`「建立活動」區塊並排示範）
- ✅ 測試（`lib/events/create-http.test.ts`，10 個）：改過的版本不被 AI 覆蓋；清空不會被補回
- ⚠️ 已知行為：編輯既有活動時重新上傳企劃書，AI 讀到的新內容會先填進這兩欄（使用者可以再改，存的是送出的內容）。沒改

## F5｜成員與權限（subagent，`fix-f5`）

- 刪掉「新增廠商目前不開放（12/11 決定）……」（正式頁與 `/dev/preview`）
- 「組員可自行寄信」下面多一列停用的「組員可以新增廠商」＋「即將推出」標籤
- 新增 `docs/ROADMAP.md`：「未來更新」列出組員新增廠商，並整理上次驗收報告「後續工作」的項目

**驗收點**
- ✅ 那句話已刪除（`grep -rn "新增廠商目前不開放" app components` → 0）
- ✅ 「組員可以新增廠商」停用＋「即將推出」（截圖 `members-1280.png`）
- ✅ `docs/ROADMAP.md` 列出這項

## F6｜總驗收

- `/dev/preview` 更新：匯入的狀態卡（未核對、沒寫入、全部寫入、部分寫入）、單頁確認欄位（3 個分頁：兩個欄位相同合成一組、example 預設不勾）、新的等待頁（不提批次、有取消）、新的「建立活動」區塊（活動頁與 Agent 卡片並排）、成員權限區塊。
- 截圖（Chrome headless，從 dev server 的 `/dev/preview` 擷取）：`docs/acceptance/fix-20261216/`
  - `import-status-1280.png`／`-390.png`：狀態卡與三種核對結果
  - `import-mapping-wait-1280.png`／`-390.png`：單頁確認欄位、等待頁、紀錄分頁
  - `events-1280.png`／`-390.png`：建立活動表單
  - `members-1280.png`／`-390.png`：成員與權限
  - 截圖只有 dev 示範頁，沒有用真的帳號登入截圖

## 本次採用的決策（請補進 Decision Log）
1. **核對這一批（F1）**：中斷的匯入批次由公關長按「核對這一批」，伺服器重新讀社團試算表決定結果，前端不能自己解除。結果記在 `import_batch.resolution_note`（固定代碼）、`resolved_by`（user id）、`resolved_at`：
   - `verified_nothing_written`：一列都沒寫 → 解除，可以重新匯入
   - `verified_all_written`：全部寫進去 → 解除，畫面顯示「完成」。原因：資料庫 trigger 只允許「等核對 → 解除」，不允許「等核對 → 完成」；用這個代碼避免新增 migration
   - `verified_partial_resume`：部分寫入、選「補寫剩下的」→ 解除，上傳同一份檔案時伺服器跳過那一批已新增的同名廠商（`resumeOf`，伺服器會確認那一批真的是這樣解除的）
   - `verified_partial_kept`：部分寫入、選「保留現狀並解除」
   - 寫入中未滿 10 分鐘不能解除（沿用資料庫規則）；讀不到表不改狀態；不刪除試算表已寫入的資料
2. **缺 migration 時擋在保留之前（F1）**：用「欄位是否存在」判斷，不用 migration 名稱。
3. **範例分頁判斷（F2）**：名稱含 example／sample／demo／template／範例／示範／說明／範本／樣本／測試／test，或資料列 2 列以下 → 預設不勾；只有一個分頁時不判斷；全部都像範例時全部勾。
4. **活動簡介／合作需求以使用者送出的為準（F4）**：`briefEdited=true` 時不呼叫 AI；沒動過且兩欄都空才重讀企劃書。
5. **onboarding 結果導向（F3）**：連接成功 → `/start?connect=ok`；連接失敗 → `/onboarding/club?connect_error=…`；建立資料庫 → `/onboarding/database?sheet=…`。舊網址由 proxy 轉址。

## 需要 Liana 決定的事
1. **Neon dev 的 migration 紀錄跟程式對不上（最重要，會擋住手動驗收）**：dev 跑過 `2026-12-13-011-reply-judgment`、`2026-12-15-012-import-batch-kind`，但這兩個名稱不在這個 repo 的任何分支（包括 `origin` 上的；推測是另一台電腦或沒 push 的程式跑的，`reply_judgment` 表也在）。程式的 `2026-12-13-011-import-batch-kind` 內容看起來和 dev 的 `012` 一樣（欄位、trigger 已存在）。結果：在這個分支跑 `npm run db:migrate -- --apply` 會被 Kysely 拒絕，101、102、201 三個 migration 都跑不了。可以選：
   - (A，建議) 找到跑那兩個 migration 的分支（問蘇？），把它們合併進來，讓名稱一致後再跑
   - (B) 在 `lib/db/migrations.ts` 補上這兩個名稱的「已執行、什麼都不做」的項目，並把程式的 `011-import-batch-kind` 改成能跳過已存在欄位——這會改到已發布的 migration 規則，需要團隊同意
   - (C) 開一個新的 Neon dev branch 從頭跑程式的 migration
   - 這次已改好 `scripts/db-migrate.ts`：遇到這種情況會列出名稱並停止，不會只印「執行失敗」。⚠️ 這次沒有權限跑 dry-run 確認訊息，請先跑 `npm run db:migrate`（不加 `--apply`）看看
2. `scripts/diag-club-token.ts`、`scripts/dev-reset-seeded-club.ts`、兩個 `.patch` 檔是之前留下的未追蹤檔案，`diag-club-token.ts` 會讓 `npm run lint` 失敗。要不要刪？
3. 「全部寫進去」用「解除＋代碼」表示，而不是資料庫的 `completed`（理由見決策 1）。如果希望資料庫狀態也是 `completed`，需要一個新 migration 放寬 trigger。

## 驗收前要跑的指令（Mac Terminal）
先決定上面第 1 點。之後：
1. 確認 `.env.local` 連的是 Neon **dev**（`ep-tiny-resonance-…`）
2. `npm run db:migrate`（先看要跑什麼）→ `npm run db:migrate -- --apply`
3. `node --env-file=.env.local scripts/diag-import.ts`（只讀）確認 `2026-12-16-101-import-batch-meta` 已執行
4. `npm run dev`

## 手動驗收步驟
1. **migration**：照上一節跑完，`diag-import.ts` 顯示 101、102、201 都已執行
2. **匯入頁不鎖死**：打開「匯入舊資料」。上次卡住的那一批其實沒有在資料庫留下紀錄（見 F1），所以應該直接看到上傳區；如果之後有中斷的批次，上方會出現狀態卡，按「核對這一批」，依結果「重新匯入」／「完成」／「補寫剩下的」／「保留現狀並解除」，之後可以重新匯入。也可以在 migration 跑之前先打開匯入頁，確認看到「系統資料庫需要更新」而不是上傳到一半才失敗
3. **用「公關贊助廠商寄信分配.xlsx」重新匯入**：上傳頁沒有欄位說明；確認欄位只有一頁；範例分頁沒勾並寫出原因；預覽區塊有「預覽：前 3 列會這樣寫進廠商名單」；等待頁沒有「批」字；確認欄位頁有「上一步」、整理中有「取消」、疑似重複頁有「上一步」、進度條上已完成的步驟可以點回去（還沒寫入時）
4. **onboarding**：先用「重設社團」，從頭走一次。連接社團帳號、建立資料庫回來時不會閃 Landing 頁；換步驟時看到 onboarding 骨架
5. **轉場**：側邊欄連續切換頁面、按各種主要按鈕：按下馬上有轉圈或最上方的玫瑰色進度條，頁面不會整片空白；側邊欄和頁首不會跟著閃
6. **建立活動**：在活動頁和首頁 Agent 各建立一次活動，修改「活動簡介」「合作需求」（也試一次清空），建立後確認寫進去的是修改後的內容
7. **成員與權限**：沒有「新增廠商目前不開放」那句話；「組員可以新增廠商」是停用的、旁邊有「即將推出」
