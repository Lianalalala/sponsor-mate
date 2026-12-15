# 驗收報告：UX 流程整理（20261215）

> 由 Claude Code 依 `docs/GOAL-UX-FLOW-20261215.md` 無人值守執行時產出。
> 整合分支：`ux-flow-revamp-20261215`（從 `agent-create-activity` 開出）。全部只在本機 commit，**沒有 push、沒有開 PR、沒有 merge 到 main**。
> 階段二用 subagent＋git worktree 讓 A、B、C 三條線同時做（分支 `track-a-import`、`track-b-agent`、`track-c-shell`），做完依序 merge 回整合分支。

## 總覽
| Milestone | 狀態 | 優先 | commit | 備註 |
|---|---|---|---|---|
| M0 準備 | ✅ | P0 | ae57b5a | Node v24.14.1；`npm ci`；基準結果見下方 |
| M1 設計系統與 App 外框 | ✅ | P0 | a82705f | 開始設定清單（P1）在 B 線接上資料（68e199c） |
| M2 權限檢查加速 | ✅ | P0＋P1 | 332bd3d | proxy.ts（P1）有做 |
| M3 整合 import-revamp、欄位只剩 3 列 | ✅（1 項 ⚠️） | P0 | a62e526（merge） | 「沒有疑似重複就不出現疑似重複頁」沿用既有邏輯，沒有自動化測試 |
| M4 等待頁：每批 50 列、準確進度 | ✅ | P0＋P1 | 0e8ff35 | 預估剩餘時間（P1）有做 |
| M5 匯入紀錄、回首頁、略過 | ✅ | P0 | 62a678f | |
| M6 首頁 Agent 升級 | ✅ | P0＋P1 | 554dff1、68e199c | 串流＋工具步驟、今日摘要、sessionStorage 都有做 |
| M7 廠商表格＋分配 | ✅ | P0＋P1 | 2e4cb30 | 復原 Toast（P1）有做 |
| M8 待辦依角色＋組員用首頁 | ✅ | P0 | 34c2557 | |
| M9 寫信流程 | ✅ | P0 | 29e9064 | 不真的寄信，只用 fake adapter |
| M10 Landing 頁 | ✅（1 項 ⚠️） | P0 | b3223aa | 已登入狀態沒有在瀏覽器實際登入測過 |
| M11 設定：重設社團／刪除帳號；寄信開關 | ✅（1 項 ⚠️） | P0 | ed1264e | 測試用假資料庫，資料庫 trigger 沒有在真的 Postgres 跑過 |
| M12 P2 加分項 | ⚠️ 部分 | P2 | f5c6024、3045dc1 | ⌘K、活動進度條、快捷鍵有做；表格排序記憶沒做 |
| M13 合併三條線＋總驗收 | ✅ | P0 | 5a814b5、9793b9e、a99e2c0、3045dc1、（最後一個 M13 commit） | |

## 檢查結果
- **基準（M0，= `agent-create-activity` 0458f33）**：`npm test` 1544／1544 通過；`tsc` 通過；`lint` 1 個 error，在**未追蹤檔案** `scripts/diag-club-token.ts`（`no-explicit-any`，不是 repo 裡的程式，本次沒動）；`build` 通過
- **階段一結束（M2 後）**：`npm test` 1552／1552；`tsc` 通過；`lint` 只剩上面那個未追蹤檔案；`build` 通過
- **各線結束（各自的 worktree）**：A 線 1559／1559、B 線 1572／1572、C 線 1589／1589；三條線的 `tsc`、`lint`、`build` 都通過
- **最終（M13）**：`npm test` **1616／1616**；`tsc` 通過；`lint` 只剩未追蹤的 `scripts/diag-club-token.ts`；`build` 通過
- **production 檢查**：`next start` 時 `/dev/ui`、`/dev/preview` 回 **404**，`/`、`/login` 回 200

### 各 Milestone 驗收點
**M0**
- ✅ 依賴已安裝，基準結果有記錄
- ✅ 報告檔已建立

**M1**
- ✅ `components/ui/` 有規格列的全部元件（Button、Input、Textarea、Select、Checkbox、Switch、Badge／StatusChip、Avatar、Card、PageHeader、EmptyState、Skeleton、Table＋批次操作列、Dialog／ConfirmDialog、DropdownMenu、Tabs、Toast、Tooltip、Kbd、ProgressBar、Stepper、SidePanel），`/dev/ui` 看得到全部
- ✅ `grep -rnE "#[0-9A-Fa-f]{6}" app components --include=*.tsx` 只剩：`app/components/brand-logo.tsx`（品牌 logo 文字色 2 處）
  - 原本的 `app/dev/washing/**` 已被 import-revamp 刪除，所以 /dev 頁面也沒有色碼了
- ✅ 所有登入後頁面都有 PageHeader，側邊欄是新樣式（社團方塊頭像＋選單、搜尋或問 Agent ⌘K、紀錄類色塊圖示、開始設定清單）
- ✅ Onboarding 是左表單、右預覽（每一步預覽都是這一步完成後的迷你 App 畫面）；歡迎頁標語已換成「從名單傳承到寄信，招商流程一站完成。」
- ✅ 主要按鈕是玫瑰色；其他玫瑰色只在 logo、選取中的導覽、focus 外框
- 舊色名 `cream`、`sand`、`ink`、`line` 等在 M13 確認 App 內已沒有使用，別名已從 `globals.css` 刪除

**M2**
- ✅ 新測試 `lib/__tests__/request-user.test.ts`：同一個 request 呼叫 5 次，Session 與成員查詢各只執行 1 次；不同 request 不共用；失敗不快取
- ✅ 既有權限測試全部通過（`lib/page-access.test.ts` 的組員首頁在 M8 依規格改成 `/dashboard`）
- ✅ `grep -rn "正在確認" app components` 只剩 `app/start/page.tsx`（轉址頁）
- ✅ 改前／改後查詢次數對照表見下方

**M2 改前／改後：每換一頁的權限檢查次數**

| 頁面 | 改前 | 改後 |
|---|---|---|
| 一般登入後頁面（首頁、待辦、活動、邀約信、成員、設定、匯入…） | 讀 Session 2 次＋查成員 2 次＋查社團名稱 1 次（`requireRole` 一套、側邊欄一套） | 讀 Session 1 次＋「成員＋社團名稱」合併查詢 1 次 |
| `/workspace/*`（廠商、往來紀錄） | 讀 Session 3 次＋查成員 3 次＋查社團名稱 1 次（多了 `WorkspaceGate`） | 同上：讀 Session 1 次＋合併查詢 1 次 |
| Session cookie 快取有效時（5 分鐘內） | 每次讀 Session 都查 session 表 | 讀 Session 不查資料庫，**只剩 1 次資料庫查詢** |

- 「讀 Session」在 Better Auth 裡本身要查 session（和 user）表；改後 5 分鐘內換頁不會查。
- `getWorkspaceCatalog` 讀完試算表後會故意「再確認一次權限」（防止讀取中途被撤權），這個保留，所以廠商／往來紀錄頁會多一次 Session＋成員查詢。
- 開發模式的 server log 會印 `[權限檢查] 12ms・資料庫查詢 1 次・pr_lead`（不印 email、token、cookie），Liana 可以自己看實際數字。

**M3**
- ✅ `import-revamp` 已 merge，相關測試與 `tsc` 通過
- ✅ 欄位對應只有 3 列（廠商名稱／聯絡方式／備註，程式先選好的標「已自動選好」）＋一行收合的「其他 N 欄會保存在舊資料封存區，不會寫進廠商名單」
- ✅ 新測試 `lib/import/__tests__/simple-map.test.ts`：Liana 檔案的 11 個欄位名稱＋虛構樣本值，AI 沒回應／有回應兩種情況都對到 3 欄、其他 8 欄封存
- ✅ 新測試：備註欄有值時，廠商備註出現 `【舊資料】備註：…`
- ⚠️ 沒有疑似重複時不會出現疑似重複頁：程式行為正確（沿用 import-revamp：沒有重複組就直接到結果頁），但沒有自動化測試
- 另外加了疑似重複頁的「全部當成不同廠商」一鍵處理（有測試）

**M4**
- ✅ 測試：396 列分成 8 批（50×7＋46），進度依完成批次計算，顯示「已整理 150／396 列」
- ✅ 測試：第 3 批失敗 → 自動重試一次 → 仍失敗時只回報第 3 批，其他批結果保留；另有測試確認只重試失敗的批次
- ✅ 寫入階段顯示步驟、分批寫入時顯示「已寫入 X／Y 列」；P1 預估剩餘時間有做、有測試
- ✅ 重新整理後，有寫入中／待核對的批次會顯示提醒並隱藏上傳區

**M5**
- ✅ `/import` 有「紀錄」分頁；沒有紀錄時顯示 EmptyState
- ✅ 寫入完成導到 `/dashboard?from=import&created=N`（有測試）
- ✅ 第一步有「沒有舊資料，略過」，存在 `club.import_skipped_at`（API 只限公關長，有測試）

**M6**
- ✅ `home-empty` 測試補齊：兩者皆空／只有活動空／只有廠商空／已略過匯入
- ✅ `from=import` 訊息（不呼叫 AI）有測試，也在 `/dev/preview` 看得到
- ✅（P1）串流時看得到工具步驟；Agent 仍然沒有任何寫入、核准、寄出、送審的工具
- ✅（P1）今日摘要的數字來自純函式，有測試
- 另外：`/dashboard?ask=文字`（⌘K 的「問 Agent」）會自動送出一次

**M7**
- ✅ migration＋DAL＋測試：唯一性、非公關長不能分配、分配給非成員被擋、停止聯絡的不能分配
- ✅ 純函式測試：平均分配、排除停止聯絡、人數除不盡時的分法
- ✅ 測試：`propose_assignment`、`suggest_assignment` 不會寫入，只產生卡片
- ✅ 廠商頁用 M1 的 Table、批次操作列、SidePanel；組員看到的廠商頁只能看、不能分配

**M8**
- ✅ 待辦計算是純函式，有測試：公關長 5 類、組員 3 類；全部寄完待辦就消失
- ✅ 測試：組員對沒分配給自己的廠商呼叫草稿 API → 403
- ✅ 測試：組員版 Agent 的工具清單裡沒有分配、建立活動
- ✅ 組員登入後到首頁（`/work` 轉到 `/tasks`）；專案裡沒有地方 import `mock-data`（舊的 lead-page／member-page 與 mock 都已刪除）

**M9**
- ✅ 測試：「稍後再確認」的草稿會出現在待辦「草稿待確認」
- ✅ 測試：沒有寄信權限的組員只能送審，寄信 API 不允許他直接寄出
- ✅ 測試：寄出成功後，待辦不再列出該廠商
- ✅ 沒有真的寄信：寄出相關驗證只用既有的 fake adapter／離線測試

**M10**
- ✅ Hero 有產品預覽（用 M1 元件做的靜態畫面，不是截圖），3 個分頁可以切換；390px 寬時改成單欄
- ✅ 3 段功能介紹，每段都有介面預覽；另有信任說明段落（沒有推薦語）
- ✅ 未登入右上角是「登入／免費開始」；已登入只有玫瑰色「繼續使用」＋頭像選單（切換帳號、登出），沒有直接露出登出
  - ⚠️ 已登入畫面沒有實際登入測過：C 線的 worktree 沒有 `.env.local`；我這邊的截圖也只有未登入狀態
- ✅ 沒有真實品牌名稱、logo 或捏造的推薦語

**M11**
- ✅ 寄信權限是 Switch 開關，開／關各有一句說明；切換要先確認，成功後跳 Toast
- ✅ 測試：重設社團後，該社團相關的每一張表都查不到資料；其他社團不受影響
  - ⚠️ 用的是記憶體假資料庫＋記錄 SQL 的假資料庫，資料庫 trigger 沒有在真的 Postgres 跑過（請在 Neon dev 實測，見驗收步驟 9）
- ✅ 測試：組員不能重設社團；公關長在還有其他成員時不能直接刪除自己的帳號
- ✅ 下方列出「會清掉的表」與「不會刪的東西」

**M12（P2）**
- ✅ ⌘K 指令面板：搜尋頁面；最上面一列是「問 Agent：〈文字〉」，Enter 帶到首頁送出。已掛在側邊欄（M13）
- ✅ 活動頁招商進度：每個活動一條堆疊進度條（未分配／已分配／已寄出）。M13 接上了分配資料
- ✅ 鍵盤快捷鍵：G 然後 H／T／V；? 顯示快捷鍵列表。已掛上（M13）
- ❌ 廠商表格的排序與篩選記憶（localStorage）：沒做（時間留給 P0）

**M13**
- ✅ 三條線都已合併：只有 `lib/db/migrations.ts` 和 migration 測試有預期中的衝突，兩邊都保留。完整檢查全部通過，lint 只剩基準時就有的未追蹤檔案
- ✅ `/dev/ui`、`/dev/preview` 在 production build 回 404
- ✅ `docs/acceptance/` 有截圖
- ✅ 報告每個驗收點都已標 ✅／❌／⚠️

## 本次採用的決策（請 Liana 確認後補進 Decision Log）
**設計與介面**
1. 設計 token 集中在 `app/globals.css` 的 `@theme`；狀態顏色集中在 `components/ui/status-chip.tsx` 的 `STATUS` 對照表，整個 App 同一狀態永遠同色。
   - 未分配＝灰、已分配＝藍、草稿待確認＝黃、已送審＝紫、已寄出＝綠、寄送結果待確認＝橘、停止聯絡／退回＝紅
2. 共用元件全部自己寫（React＋Tailwind），沒有裝新套件。Dialog 和 SidePanel 用原生 `<dialog>`，自帶焦點鎖定和 Esc 關閉。
3. `catalog-view`、`compose`、`letter-editor` 這幾個檔案會被測試直接轉譯，而且只允許固定幾個模組，所以它們用同樣的 token class 寫，沒有 import `components/ui`。

**權限與載入**

4. 頁面用 `getRequestUser()`（React `cache()`），同一個 request 只查一次登入者；API 仍然每次都查（`getCurrentUser`）。
5. Better Auth 開啟 `session.cookieCache`（5 分鐘）。
   - 角色仍然每次從 `club_member` 查，所以把人移出成員會立刻生效
   - 只有「登出其他裝置」最慢 5 分鐘才生效
6. `proxy.ts` 只做樂觀檢查：沒有 session cookie 就導去 `/onboarding`。真正的權限檢查仍在每一頁伺服器端做。

**匯入**

7. 「聯絡方式」預設包含 Email、電話、其他聯絡管道、混合欄位、聯絡窗口，以及看起來像聯絡資料的欄。
   - 窗口職稱、產業類別、舊活動、舊狀態、舊日期一律封存，不寫進廠商名單
8. 舊表的備註寫成 `【舊資料】欄名：內容；欄名：內容`。
9. 「全部當成不同廠商」會先幫同名的列填好「名稱（2）」，可以再改；伺服器寫入前仍會檢查同名（D-037）。
10. 寫入進度用「列」計算，不是用「家」：伺服器是以列為單位分批寫入。
11. 「略過匯入」存在 `club.import_skipped_at`。

**分工與 Agent**

12. 分配以「活動」為單位，存在 Neon 的 `vendor_assignment`，不回寫試算表。
13. 平均分配用連續切塊，前（家數 % 人數）位各多分 1 家；停止聯絡和已經分配的廠商不參與。
14. 待辦只算進行中的活動；徽章數字是所有類別的件數加總。
15. 「稍後再確認」不另外存狀態：還沒送審、還沒寄出的草稿一律算「草稿待確認」。
16. 組員看得到廠商表格，但只能看。
17. 首頁對話存在 sessionStorage，只存文字、連結、步驟和信件卡片 ID。
    - 確認卡不還原；信件卡片重新顯示時向伺服器重讀
    - key 是使用者 id 的雜湊
18. `/api/agent` 改成 NDJSON 串流回傳。

**帳號與設定**

19. 「重設社團」只刪 `club` 那一列，其他表靠外鍵連帶刪除。
    - 寄信、匯入、建表的表本來就擋「直接刪除」、允許「連帶刪除」，所以不用新增繞過保護的開關，一般路徑的稽核保護不變
    - 有測試從 migration 推算連帶刪除的表，必須跟 `lib/account/tables.ts` 的清單一致；之後新增掛在社團底下的表，測試會提醒更新清單
20. 刪除在同一個資料庫交易裡完成，角色和成員數在交易裡再查一次。
    - 社團 Google token 在交易成功後才撤銷，失敗只記固定代碼
21. 「也把系統建立的試算表移到垃圾桶」有做：現有的 `drive.file` 權限碰得到系統建立的檔案。預設不勾，只有社團有試算表、授權有效時才顯示。
22. 設定頁組員也能進（為了「刪除我的帳號」）；「社團 AI 金鑰」和「重設社團」只有公關長看得到。
23. 「切換帳號」＝登出後回 `/onboarding`；Google 登入本來就會要求重新選帳號。

## 需要 Liana 決定的事
1. **跑 migration**：這次一律沒跑。驗收前請在 Neon `dev` branch 執行，指令見下一節。
2. **真的寄信的測試**：這次沒有呼叫 Gmail 寄出。請用測試信箱，照驗收步驟 8 由人來做。
3. **匯入時其他欄位要不要寫進廠商名單**：窗口職稱、產業類別、舊活動、舊狀態、舊日期目前一律封存，不寫進廠商名單。要不要保留其中幾欄？
4. **要不要做「轉移公關長」**：目前公關長在還有其他成員時不能刪除自己的帳號，畫面提示「先移除其他成員，或改用重設社團」。
5. **⌘K「問 Agent」把文字放在網址裡**（`/dashboard?ask=…`）：這是照規格做的，請確認可以接受（文字會留在瀏覽器紀錄）。
6. **沒有新安裝任何 npm 套件**，也沒有寫入任何真實社團的 Google 試算表。

## 驗收前要跑的 Migration（逐條列出指令；先在 Neon dev 跑）
先確認 `.env.local` 的 `DATABASE_URL` 是 Neon **dev** branch，不是 main。

Mac（Terminal）／Windows（PowerShell）指令相同：
```
npm run db:migrate -- --apply
```

會依序套用這 4 個還沒跑過的 migration：
1. `2026-12-13-011-import-batch-kind`：import-revamp 帶進來的，匯入批次種類與欄位對應
2. `2026-12-16-101-import-batch-meta`：`import_batch` 加 `source_name`（只存檔名）、`result_counts`（只存數字）
3. `2026-12-16-102-club-import-skipped`：`club` 加 `import_skipped_at`
4. `2026-12-16-201-vendor-assignment`：建立 `vendor_assignment`，`club_id` 刪除時連帶刪除

跑完可以用 `npm run db:check` 確認。

## 重設社團會清掉的表／不會刪的東西
**重設社團會清掉**
- `club`（這個社團那一列）
- 連帶刪除：`club_member`、`club_connection`、`spreadsheet_provisioning`、`import_batch`、`mail_draft`、`mail_draft_revision`、`mail_review_event`、`mail_send_attempt`、`mail_writeback_job`、`mail_send_conflict`、`vendor_assignment`
- 這個社團所有成員的 `user_profile`
- 另外撤銷社團 Google 帳號的 refresh token

**刪除我的帳號另外會清掉**
- 自己的 `session`、`account`、`user`（Better Auth），以及伺服器端清掉登入 cookie

**不會刪的東西**
- 社團 Google 雲端硬碟裡的試算表、資料夾、企劃書：那是社團的資料，畫面上有說明
  - 只有勾了「也把系統建立的試算表移到垃圾桶」（預設不勾）才會移到垃圾桶
- 其他成員的個人登入帳號：重設社團只把他們移出社團
- 寄信／審核紀錄裡的操作人 user id：只有 id，沒有姓名或 Email

## 沒做完的 P1、P2
- P2：廠商表格的欄位排序與篩選條件記憶（localStorage）沒做
- P2 小缺口：`/dev/preview` 的確認對話框用靜態畫面呈現，沒有真的彈出（避免寫入）
- 其他 P1 都已完成：M1 開始設定清單、M2 proxy、M4 預估剩餘時間、M6 串流、今日摘要、sessionStorage、M7 復原 Toast

## 後續工作
- **回信判讀**：已有 `agent-reply-judgment` 分支。讓 Agent 讀廠商回信、建議更新往來狀態，並產生確認卡。
- **催信規則**：之後定天數與次數。由程式算，Agent 只擬稿。
- **往來紀錄「負責組員」回寫**：把 Neon 的分配同步到社團試算表，方便換屆交接。
- **每日摘要 Email**：每天早上寄「今天待辦」給組員。
- **Agent 成果統計**：設定頁列出 Agent 這週擬了幾封、分配了幾家，期末報告可以直接用。
- **轉移公關長**：見「需要 Liana 決定的事」第 4 點。
- **整理元件 API**：subagent 提出的元件需求，這次沒有改既有元件的 API。
  - Button 支援尾端圖示、Card 的 footer 欄位、Field 支援一般 children
  - 檔案上傳按鈕（FileButton）、沒有 role 的 Callout
- **工作環境整理**：
  - 本機有 3 個由 worktree 工具留下的空分支 `worktree-agent-*`，可以刪
  - `app/sign-out.tsx` 已經沒有地方使用
  - 未追蹤的 `scripts/diag-club-token.ts` 有一個 lint error（基準時就有）

## Liana 手動驗收步驟
0. 準備
   - 確認 `.env.local` 連的是 Neon **dev**，跑 `npm run db:migrate -- --apply`
   - 跑 `npm run dev`，打開 http://localhost:3000
1. **Landing 頁**
   - 未登入：右上角是「登入／免費開始」；Hero 下面的預覽有 3 個分頁可以切換
   - 把視窗縮到手機寬度，預覽會改成單欄
   - 用公關長帳號登入後回 `/`：右上角只有玫瑰色「繼續使用」＋頭像；點頭像才看得到「切換帳號／登出」
2. **換頁速度與介面**
   - 在側邊欄連續點首頁 → 待辦 → 活動 → 廠商 → 成員與權限：側邊欄不會消失，內容先出骨架再補資料，不會出現「正在確認…」
   - 看 Terminal 的 `[權限檢查] …ms・資料庫查詢 N 次`
   - 按 ⌘K 會打開指令面板；按 G 再按 T 會跳到待辦
   - 整體看是否像商業產品；元件總覽在 `/dev/ui`，登入後畫面的示範在 `/dev/preview`
3. **匯入**（公關長）
   - 到「匯入舊資料」，上傳「公關贊助廠商寄信分配.xlsx」
   - 欄位對應應該只有 3 列（廠商名稱／聯絡方式／備註），都標「已自動選好」，底下有一行「其他 8 欄會保存在舊資料封存區…」
   - 按「確認，開始整理」：看到「已整理 X／Y 列」、進度條和步驟
   - 完成後按「回首頁，建立第一個活動」，網址應該是 `/dashboard?from=import&created=N`，首頁顯示「已匯入 N 家廠商…」
   - 回 `/import` 的「紀錄」分頁：看得到檔名、列數、新增幾家、狀態「完成」
4. **新社團首頁引導、略過匯入**
   - 用另一個新社團的公關長登入：首頁輸入框下面有「建立活動」「匯入舊資料」兩張卡
   - 到 `/import` 按「沒有舊資料，略過」：回到首頁後，匯入卡變成一行小連結
5. **分配**（公關長）
   - 到「廠商」，選活動，勾幾家 → 底部浮出「已選 N 家・分配給」→ 選「我自己」→ 跳 Toast，5 秒內可以「復原」
   - 在首頁輸入「幫我把〔活動〕還沒分配的廠商平均分給大家」→ 出現平均分配確認卡 → 可以調整 → 按「全部確認」才寫入
6. **寄信權限開關**
   - 到「成員與權限」切換「組員可自行寄信」：會跳確認，成功後出現 Toast；開／關各有一句說明
7. **組員**
   - 用組員帳號登入：落在首頁，側邊欄是首頁、待辦、廠商、往來紀錄、設定
   - 待辦看得到分配給自己的廠商，按「請 Agent 擬稿」→ 首頁出現信件卡片
   - 在開關關閉時只能按「送公關長審核」
   - 請 Agent 寫一家**沒**分配給自己的廠商 → 應該被拒絕
8. **公關長核准**（**會真的寄信，請用測試信箱**）
   - 公關長的「待辦 → 待核准」出現那封信 → 按「核准並寄出」
   - 寄出後，那家廠商從待辦消失，廠商頁狀態變「已寄出」
   - 也試一次「退回」並填原因：組員的待辦出現「送審被退回」
9. **重設社團**（請用測試社團）
   - 組員打開「設定」：看不到「重設社團」
   - 公關長在還有組員時，「刪除我的帳號」不能按
   - 公關長在「設定 → 危險區域」按「重設社團」，輸入社團名稱，按「永久刪除，無法復原」→ 回到 Landing 頁
   - 再登入會從 onboarding 第一步開始；社團雲端硬碟的試算表還在

## 截圖
用本機 Chrome headless 從 dev server 截圖（沒有安裝新套件）。`/dev/preview` 很長，切成幾段：
- `docs/acceptance/landing-1280.png`、`docs/acceptance/landing-390.png`：Landing 頁（未登入）
- `docs/acceptance/dev-ui-1280.png`、`docs/acceptance/dev-ui-390.png`：元件總覽
- `docs/acceptance/preview-1280-part1.png` ～ `part4.png`：`/dev/preview`，寬 1280
  - 依序是首頁（新使用者、匯入完成訊息、今日摘要、串流步驟）、欄位對應、等待頁、匯入紀錄、廠商表格＋批次操作列＋SidePanel、分配確認卡、待辦（兩種角色）、信件卡片各狀態、成員權限開關、危險區域
- `docs/acceptance/preview-390-part1.png` ～ `part8.png`：同上，寬 390

注意：
- 截圖只有未登入狀態和 dev 示範頁，沒有用真的帳號登入截圖
- `/dev/preview` 為了同一畫面放下 SidePanel，把詳情面板畫在表格旁邊，所以 1280 寬時狀態欄會被擠窄；實際廠商頁的 SidePanel 是從右側滑出、蓋在表格上
- 從 Claude Code 的內建瀏覽器開不了 dev server（沒有權限讀取 Downloads 資料夾），所以改用 Terminal 啟動 dev server 截圖
