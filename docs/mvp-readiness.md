# MVP 功能與驗收矩陣

盤點日期：2026-12-11 中午。基準 main：`e3c5a22d472b982d63545524321bc1bee6053de5`（PR #29 已合併）；新增 `/workspace` 與①②③正式唯讀資料流程。
「後端」指已接實際 Session／權限／資料來源的產品路徑，不以 TypeScript 檔案或單元測試代替完成證據。
「前端」指能呼叫該正式後端的網頁；尚未取得任何一條完整產品流程的真實 E2E 通過證據。

## 原始證據與整合缺口

- [Decision Log](https://app.notion.com/p/3f42685d187981d48ab0c18c2caffeea)：D-004、D-013、D-020～D-035。
- [System Architecture](https://app.notion.com/p/3f42685d1879816e8378dd53a127cb8b)、[Project Tracker](https://app.notion.com/p/e282685d18798341aa1f0120d87e5a2d)。Tracker 的「成員／權限、審核、DWM、SheetsConnection」仍在進行中。
- PR #21 合併至 `club-connect`，#22 合併至 `sheets-connection-read`；兩者雖標示 merged，程式未經祖先關係進入上述 main。
  PR #29 重用 #21 的唯讀接線並加入工作區；目前 main 已有 Session／綁定／Token Provider 讀取路徑。不重寫 OAuth／Neon。
- Liana 的 `member-page`／`lead-dashboard` 明確使用 mock-data；`ai-byok` 仍為離線供應商／key 元件，均未合入 main。不得將這些展示頁當成正式資料流程。
- Liana 的 `import-write@8719480` 已有匯入 commit／BatchStore／介面程式，尚未合入 main 或完成本輪審查；下一步應先審查重用，不能重做一套。`provisioning-store@ddb2985` 已移除 S07 的 `not_found_after_wait` 解除路徑，但此修正不是 `import-write` 的祖先，尚待安全整合與驗收。
- 既有 #22 驗收材料保留在其分支；不另抄寫整份文件。未經授權，不執行寄信、Sheets 寫入、migration 或 seed。

## 全站功能矩陣

層級：未＝尚未實作；核＝只有離線核心／未接產品的內部元件；後＝已有正式後端；頁＝已有可操作前端；E2E＝已有真實驗收證據。部分完成在欄內逐項說明。

| 範圍 | 核心／正式後端 | 可操作前端 | 真實 E2E | 缺口與主要來源 |
| --- | --- | --- | --- | --- |
| 1. Google 登入、社團連接、onboarding | 後：Better Auth＋Neon、社團 OAuth callback 與連接交易 | 頁：`/login`、首頁連接社團表單；Google 社團授權與個人登入分開 | 未驗證 | main migration／成員名單與正式授權設定需核實；新建資料庫 onboarding 未完成。`lib/auth.ts`、`club-connect/*` |
| 2. 角色、成員管理、權限 | 後：可信成員／社團／公關長檢查；未：邀請、移除、交接、D-034 成員能力開關 | 頁：兩角色均可查閱①②③；匯入仍限公關長；未：成員管理頁 | 未驗證 | ③負責組員僅顯示，不以姓名猜測角色／寫入權限。`members*.ts`、`current-member.ts` |
| 3. 五張 Sheets 建立／讀寫 | 核：建表／防重複 orchestration；後：可信唯讀連線及①②③欄序／資料驗證；低階 RAW 寫入不能代表業務寫入完成 | 頁：①②③正式瀏覽；未：main 的建表、④⑤正式瀏覽與正式寫入頁 | 未驗證 | Liana provisioning／import-write 有未合併實作，須先審查；已有試算表須可信綁定及社團 OAuth。`sheets/connection*`、`provisioning.ts` |
| 4. 廠商、活動、往來管理 | 後：本輪同社團完整表、標題／ID／關聯驗證；未：正式新增／修改／停止聯絡寫入服務 | 頁：`/workspace/vendors`、`activities`、`records`；搜尋、活動篩選、詳情、分頁 | 未驗證 | CRUD 的授權、條件更新、ID 分配及未知寫入去重仍缺；本輪不冒充可編輯管理系統 |
| 5. DWM 匯入與確認 | 後：main 的上傳、AI 欄位建議、清洗 API；核：確認／合併／寫入計畫；分支：Liana import-write 有批次 Store 與 commit 待審 | 頁：main `/import` 預覽、修改確認；儲存按鈕停用 | 未驗證 | 先審查現有分支的可信來源、伺服器重驗、持久化保留、部分寫入與競爭處理，不直接合入或另做一套 |
| 6. AI 信件生成、編輯、版本 | 核：公版生成、版本封裝／SHA-256；未：正式 AI 草稿流程、Neon 草稿 DAL | 未；Liana 分支為假資料卡片 | 未驗證 | D-032 儲存仍待定；需可信讀寫與條件 revision。`drafts/*`、`mail-storage/*` |
| 7. 逐封審核／失效 | 核：submit／approve／reconcile、E01／E02、版本失效；未：正式審核事件 DAL | 未：正式佇列；mock 核准按鈕不計完成 | 未驗證 | 審核操作、事件保存、能力開關、競爭處理。`mail-review/*`、`mail-send/guards.ts` |
| 8. Gmail 寄送＋④回寫 | 核：D-033 契約、單次 HTTP Adapter、MIME／附件、④25欄 Mapper／worker；未：正式 Neon send／outbox 實作與完整接線 | 未：④瀏覽、正式寄送、unknown 人工核對與補寫操作 | 未驗證 | sent＋outbox 同交易、不可逆 claim／beginAppend、可信附件與內容參照、拒絕證據；無公開寄信入口。`mail-send/DELIVERY.md` |
| 9. 追蹤、催信、人工回覆 | 核：日限額、聯絡次數／日期、催信規則；未：正式追蹤讀模與補登寫入 | 頁：③原有進度查閱；未：催信建議與回覆補登 | 未驗證 | Gmail 僅 gmail.send，回覆必須人工補登；不讀信箱、不以 UI 推算結果取代正式紀錄。`rules/*` |
| 10. Agent 對話與工具 | 未：正式對話、工具授權、持久化工作與可核准動作 | 未；Liana 分支為寫死回覆／假動作 | 未驗證 | 先接完整業務服務再給工具，Agent 不能直接寄信；不能直接接 mock actions |
| 11. AI Provider／BYOK／設定 | 後：環境變數的 Claude 僅用於清洗；核：Liana ai-byok 分支三供應商、加密與驗證；未：正式社團 key DAL | 未：BYOK、能力開關、社團名稱編輯頁 | 未驗證 | 重用 Liana key/provider 接口；公關長設定與 D-035 fallback、費用控制。不得自行另做 |
| 12. 異常、隔離、紀錄、交接 | 後：Session 社團隔離、OAuth token 加密與固定錯誤碼；核：審核／寄件事件與 unknown；未：完整操作紀錄／交接流程 | 頁：讀取錯誤與權限提示；未：操作歷程、交接與管理恢復 | 未驗證 | 確認稽核保存政策、資料清除、成員交接與人工恢復權限；不把原始例外或郵件正文寫入日誌 |
| 13. UI、手機、正式 E2E | 頁：登入／onboarding／匯入、工作台與①②③；Logo 與品牌色已合併 #27／#28 | 部分；草稿／審核等仍未完成 | 未取得完整產品流程通過證據 | 三清單離線實際元件於320／390／1280px檢查通過；手機卡片、桌面表格。未登入導向通過，不代表正式登入資料 E2E |

目前沒有任何一個完整模組可宣稱「整套正式 E2E 完成」。新工作台使用真實接口，未設定／未授權／讀取失敗不會顯示假的零筆或樣本資料。

## 最短整合路徑與本輪邊界

1. **已合併 #29**：把可信 SheetsConnection 接回 main，提供公關長與組員登入後工作首頁、①②③搜尋／篩選／詳情與共用導航。
   入口皆走正式 Session，來源由 Neon 社團綁定與社團 Token Provider 決定，前端不能指定 clubId／spreadsheetId。
   標題、重複 ID、③①②關聯異常時停止，保留實際列號；讀後再次核對社團／角色。不讀④⑤、沒有業務寫入接口。
2. **下一個完整流程**：公關長登入 → 設定／綁定資料庫 → DWM 上傳／確認 → 可信批次 commit → ①③⑤讀回驗證。
   先審查 Liana 的 `import-write` 和 provisioning 修正，再補最小接口；前端 write-plan、未知 append 的「查不到」不能作為直接重寫授權。
3. D-007 本輪允許兩角色從網頁查閱必要社團資料；若未來新增僅限個人分配的工作頁，須先定義可信成員識別／分配讀模，不靠姓名判權。
4. 草稿 DAL／事件 DAL 到位後，完成草稿編輯 → 逐封審核 → 寄前檢核，再接既有 D-033／Gmail／④ outbox。
5. 最後將正式業務服務包成 Agent 工具，接 BYOK／設定、追蹤／人工回覆與操作紀錄。不要把對話 UI 或 mock cards 當成核心服務。

本輪沒有改 Liana 的 `lead-dashboard`、`member-page`、`ai-byok`、OAuth／Neon 原始實作或進行中 migration。
草稿、審核、寄信及寫入按鈕未被製造成可點但不保存的假功能。

## 驗收矩陣

所有項目都要同時有網頁入口、可信後端、資料保存、權限與失敗／重複處理、測試證據；目前列「待接口」的不能驗收為完成。

| 流程／角色 | 入口與正式資料 | 成功條件 | 錯誤／重複操作與證據 |
| --- | --- | --- | --- |
| 公關長登入／onboarding | `/login`、首頁 OAuth routes；Better Auth／club／member | 已驗證帳號進入正確社團，陌生帳號無權限，連接成為公關長 | 舊 state／重複連接／無效授權不覆寫；需受控 Google＋Neon E2E，現有 unit tests 不能代替 |
| 公關長／組員瀏覽①②③ | 首頁 → `/workspace` → `/workspace/{vendors,activities,records}`；正式 SheetsConnection | 顯示自己社團的實際值、ID、列號、關聯、搜尋與25筆分頁 | 未登入導向登入；缺綁定／壞資料不冒充0；重複閱讀不寫入、跨社團拒絕。79項 Connection／工作區／UI離線測試，真實 E2E 待測 |
| 組員個人分配工作頁 | 既有③負責組員可查閱；獨立個人工作流程未接 | 角色來自正式 Session，不猜姓名；跨社團 ID 不可存取 | 若新增個人限定工作範圍，需先確認可信 assignment 契約；Liana mock 頁不計正式完成 |
| 成員與社團設定／公關長 | 待成員／設定 API 與頁面 | 邀請、移除、能力開關、交接正確保存並立即生效 | 無權限／最後管理者移除／重複提交安全；需資料庫及網頁 E2E，尚未完成 |
| 建立五張表／公關長 | provisioning-store 有未合併入口 | 一個社團建立一份、保存 binding、五表標題與欄序正確 | 並發／結果不明不重建；ddb2985 已修 S07，待整合與受控驗收，不宣稱真實防重複完成 |
| DWM／公關長 | `/import` 目前只到預覽；待批次 prepare／commit | 一次確認後①③⑤保存，必要時②歷史活動，讀回與來源一致 | 重複提交同批不重複寫；過期／改版／無權限拒絕；未知寫入先核對，尚未完成 |
| 廠商／活動／往來操作 | 本輪只有讀取頁；待正式 mutation service | 新增、修改、停止聯絡與關聯更新持久化，ID由後端分配 | E02 即時阻擋寄件；競爭／不同 revision／重複ID停止，不能直接信任前端表格 |
| 草稿／被授權成員 | 待草稿 API、編輯頁與不可變版本來源 | 保存、重新開啟仍同版；內容異動使舊核准失效 | conditional revision、跨社團拒絕、無金鑰錯誤可理解；目前只有核心測試 |
| 審核／被授權審核者 | 待正式事件 DAL 與佇列 | 逐封核對後保存核准者、時間、digest；修改即失效 | 重複／舊版核准拒絕、失效保存失敗不寄；不能使用 mock actions |
| Gmail＋④／授權操作者 | 待 Neon Store／outbox 接線後才開放寄件 | reserve → 單次 Dispatch → API ID → sent＋工作同交易 → ④唯一正確列 | unknown 禁自動重寄、④失敗不回滾 sent、beginAppend 不重授；既有49＋82測試不是實際 E2E |
| 催信／回覆補登 | 待正式讀模、人工補登 API 與頁面 | 使用真紀錄推算日期／上限，人工回覆保存④且不計寄信次數 | 拒絕／停止聯絡／待確認不直接催信；不能自動讀 Gmail |
| Agent／BYOK | 待 Liana provider/key DAL 與正式工具 | 對話產生可核對動作，Key不回前端；每個工具保留原授權 | 不能繞逐封核准、不能猜日期／額度；付款／重複確認與工具超時需測試 |
| 交接／恢復／手機 | 待正式操作紀錄及受控全站驗收 | 公關長與組員在手機完成各自授權任務，有可追溯紀錄 | 實際帳號、有效綁定、非機密證據；本輪不執行真實寄信／寫表／migration |

## 需要 Liana 交付的具體接點

- **部署／onboarding**：確認 main migration 與成員名單、dev endpoint→branch 證據；提供已審查的建表 Store／API、綁定與人工恢復規則，不清理未決作業。
- **組員工作分配**：若新增個人限定工作頁，需可信 `memberId → recordIds／eventIds` 與③負責組員的儲存映射；不阻擋本輪 D-007 已授權兩角色查閱①②③，也不能用姓名推定新增／寄件能力。
- **匯入持久化**：保存已核對批次的 prepare/read 接口，commit 接收 batchId＋expectedRevision，伺服器重新核對角色、來源及合併決定；具持久化保留、固定ID與未知寫入核對能力。
- **草稿／審核**：list/read/saveVersion(expectedRevision)、submit/approve/reconcile 的正式 DAL 與事件保存。沿用既有 envelope／digest，不另造資料表或存儲方案。
- **寄送／回寫**：既有 MailSendAttemptStore＋MailDeliveryStore＋MailWritebackStore 正式實作；sent＋outbox 同交易、claim/CAS、附件 manifest／bytes 與可讀內容參照。D-032 未定、全社團暫停與 confirmed_not_sent 未定事項保持原樣。
- **BYOK／交接**：社團加密 key 的授權讀寫與設定 API、D-034 能力旗標、成員交接／稽核事件；重用 ai-byok 分支的模型元件。

這些是接線阻塞清單，不是新增 migration 或替 Liana 決定實體 schema 的提案。
