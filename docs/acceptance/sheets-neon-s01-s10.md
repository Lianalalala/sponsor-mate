# 12/18 Sheets／Neon S01～S10 受控驗收操作說明

準備日期：2026-12-08（Asia/Taipei）。本文件是執行程序與覆蓋盤點，**不是 E2E 通過紀錄**。
本輪不執行 Google／Neon 操作、migration、故障注入、解除作業或 OAuth 撤銷，也不處理寄信。

規格來源：[Notion「內部測試與修 bug」12/18 驗收矩陣](https://app.notion.com/p/3fb2685d18798160b44ec59e51dfabb3)。
以 2026-12-08T13:26:54.397Z 取得的版本為準；實際執行前重讀最新矩陣，差異交由兩人確認。

## 1. 已核對的程式基底

| 遠端分支 | SHA | 與本次驗收的關係 |
| --- | --- | --- |
| `main` | `8729e6a1570b167aeca472b35ff9828bfac8ef18` | 尚無正式社團 Session／Neon OAuth 接線 |
| `club-connect` | `08615e8e9e3a2395d15a61cdc2b15730ee15ca0f` | 包含最新 main，另外 8 個 commit；Session、成員、token provider |
| `provisioning-store` | `c1917efc3702c2210ef49d61e94c0364e048d0b4` | 在 club-connect 上另有 5 個 commit；正式作業 Store、migration、POST 建表入口 |
| `sheets-connection-read` | `35c996ffd802f1d373dcd67cf501d7a9d5693d3a` | 在 club-connect 上另有 2 個 commit；lockfile 修復及 GET 狀態入口 |

本輪 fetch 時沒有 Open PR。後兩個功能分支尚未彼此整合，也尚未進 main。
驗收準備分支 `sheets-neon-acceptance-prep` 以 `35c996f` 為基底，只有本文件及離線證據工具，未合併其他分支。
另以 `c1917ef` 的 detached worktree 執行其既有離線測試，不修改 Liana 的分支。

正式共同環境應先依 D-022 完成 club-connect PR，再分別整合 provisioning-store 與 sheets-connection-read；
以實際合併後的乾淨 SHA 重跑測試／TypeScript／lint／build。不能只把某個分支測過就當成兩個正式入口都已部署。

## 2. 測試身分、環境及安全證據

| 代號 | 必要身分／用途 |
| --- | --- |
| `ANON` | 無痕視窗，沒有個人 Session |
| `A_LEAD` | 已驗證個人 Google 登入；Neon 名單中的 A 社團 `pr_lead` |
| `A_MEMBER` | 已驗證個人登入；A 社團 `member`，供 S02 及一般成員讀取 |
| `B_LEAD` | 不同個人登入、不同 B 社團的 `pr_lead`，供跨社團正向對照 |

身分代號不是真實 Email；真實帳號、club ID、Sheet ID 對照由兩人在受控位置管理，不放本報告或 repo。
建議三個測試成員身分、兩個社團及無痕視窗，遵守 D-028 一人只屬一個社團，不靠前端改角色。
社團 Google 帳號只用於 OAuth／Drive 核對，日常操作用上述個人身分。

實際操作前由 Liana 確認 Neon **dev**、Better Auth 既有表、club／club_member／club_connection，
以及 `2026-12-04-002-spreadsheet-provisioning`、`2026-12-04-003-spreadsheet-provisioning-fix` 已依授權流程套用。
本文件不授權 migration。既有 `npm.cmd run db:check` **沒有強制辨識 dev 的安全鎖**，不能只因腳本註解就認定連到 dev。
先從 Neon 管理介面確認目標環境；不要輸出連線字串或環境變數。

Google 測試帳號須已有受控 OAuth 授權與 `drive.file` 存取；既有 provider 同時檢查 gmail.send，但本輪不呼叫 Gmail。
正式環境設定由持有人處理，本輪不讀取／複製 `.env.local`。啟動網站會使後續操作碰到真實服務，須另行授權才做。

證據一律只保存：案例、模式、實際 commit、操作者代號、身分代號、時間、布林觀察、證據編號及 Issue 數字。
資料庫由 Liana 核對後只回報 `status`／`stage`、計數、是否有綁定、社團／作業／Sheet ID 是否相等的布林值；
不要貼 `SELECT *` 結果、原始 SQL 參數或 token 欄位。唯一索引、交易／重啟保證須以真實 dev 驗證，假 driver 不代表已驗收。
綁定一致性是 `club.spreadsheet_id === spreadsheet_provisioning.spreadsheet_id`，並另核對同一個 club_id／operationId；
**operationId 是作業識別，不能拿它直接與 Google spreadsheetId 比相等。**

畫面只截固定回應、必要分頁與標題；裁掉網址列的 Sheet ID、帳號頭像、Email、社團名稱及任何資料列。
不匯出 HAR、不貼 Cookie／Authorization／OAuth code、不保存完整 Google 錯誤或 Network Request Headers。
截圖／日誌由人檢查遮蔽後保存於受控位置，以 `S03-SCREEN-01`、`S05-DB-01` 等編號引用，不貼分享網址。

## 3. 既有測試覆蓋

以下都是可立即重跑的離線覆蓋；**十項真實 E2E 仍全部未測**。

| ID | 現有離線依據 | 尚未被離線測試保證的部分 |
| --- | --- | --- |
| S01 | `connection.test.ts`「未登入」與偽造 header；c1917ef `provisioning-flow.test.ts`「沒登入」 | 真 Session、部署的兩個入口、真服務無業務寫入 |
| S02 | `provisioning.test.ts` 無有效公關長；c1917ef flow 組員／名單外拒絕 | Store 的 Neon 實際角色查詢及拒絕後狀態不變；DummyDriver 的鎖查詢檢查不代表角色查詢已實際通過 |
| S03 | `create-spreadsheet.test.ts` 五頁／標題／說明／下拉；`provisioning.test.ts` reserve→ID→complete | 真 Google 建檔與 Neon 交易、真正的 ID 綁定一致性 |
| S04 | 核心已有綁定不建表、完整流程第二次不建表；c1917ef flow 既有檔案 | 跨請求持久化、真 Drive 無第二份 |
| S05 | 核心「兩個同時請求」假 Store；c1917ef store 驗證鎖定 SQL 與唯一索引定義 | 真 PostgreSQL 鎖、跨連線／重啟；Google 檔案數量 |
| S06 | 核心「建立失敗保留 ID 與階段」「ID 保存失敗」「Google 完成但綁定未提交／已提交回應遺失」 | 真 dev 未決紀錄、實際初始化／寫入故障的受控注入 |
| S07 | 核心 creation_unknown、未決作業阻擋、新核心實例仍不重建；c1917ef flow 回應不明 | 真進程重啟與 Google 不明結果；人工解除證據與權限仍待確認 |
| S08 | connection 的偽造 query／header、換社團／換綁定、兩社團並行；核心跨社團／作業 ID 拒絕 | 真正兩個 Session／兩個已綁定社團；Neon 的實際隔離 |
| S09 | `club-access-token.test.ts` invalid_grant、scope、暫時錯誤、密文綁定；connection 錯誤安全輸出 | 真授權失效、可恢復的測試帳號、D-029 重連流程 |
| S10 | connection 的 member／pr_lead 五頁標題、欄位錯誤、只回固定狀態；connection-db 真查詢形式 | 真 Google 標題、真 Session＋Neon＋OAuth 接線 |

本分支測試路徑位於 `lib/sheets/__tests__/`，token 測試位於 `lib/__tests__/club-access-token.test.ts`。
c1917ef 的 [flow](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/lib/__tests__/provisioning-flow.test.ts)、
[store](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/lib/__tests__/provisioning-store.test.ts) 與
[messages](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/lib/__tests__/provisioning-messages.test.ts)
三檔本輪另跑 29 項通過；其中 store 用 DummyDriver／SQL 定義檢查，沒有真的執行交易或 constraint。

## 4. 受控執行順序（本輪只準備，不執行）

先 S01、S02；再 S03→S04→S10；接著 S08。S05 使用另一輪**全新、未綁定**的隔離 fixture。
不要把已建好社團的 spreadsheet_id 清空來重跑；每個 fixture 的個人帳號／社團對應由 Liana 核准準備。
S06、S07、S09 的故障／撤銷放在可棄置 fixture 的末輪；執行資格不足就記 blocked。

| ID／執行身分 | 操作（另行授權後） | 預期結果與安全證據 | 執行前阻擋 |
| --- | --- | --- | --- |
| S01／ANON | 在測試網站無痕視窗呼叫 `GET /api/club/sheets/status`；從同站以 POST 呼叫 `/api/club/spreadsheet` | GET 401 `{status:not_signed_in}`；POST 303 `/?sheet_error=not_signed_in`。保留原始 303，別把跟隨導回首頁的 200 當結果；核對沒有新作業／綁定／Google 建檔 | 兩入口須整合部署；POST 須有同站 Origin，缺 Origin 的 bad_request 不能當未登入驗收 |
| S02／A_MEMBER | 用已登入組員對同站建表入口 POST | 303 `/?sheet_error=forbidden`，不建立作業或 Google 檔。記錄拒絕與前後狀態相同的布林值；一般組員讀取狀態仍是允許行為 | 正式 provisioning 入口、Neon 測試成員 |
| S03／A_LEAD | 確認全新社團無綁定／未決作業，先 GET 應為 needs_setup，再按一次「建立資料庫」 | reserve 後一份新檔，五頁正式名稱、1 列標題、2 列說明、3 列起資料、已確認下拉；complete 後 club 與該作業記下的 spreadsheet_id 相等。記錄布林值／遮蔽畫面；不要求未實作公式 | 兩功能 PR、dev migration、受控 OAuth、建檔授權 |
| S04／A_LEAD | 對 S03 同一已綁定社團再次按建立 | 303 `/?sheet=ready`，相同綁定與完成作業，Google 沒有新建檔。比較前後計數及 ID 相等布林值，不保存實際 ID | S03 成功 |
| S05／A_LEAD | 全新 fixture、同一公關長兩個分頁／兩個並發同站 POST；先確認不是已綁定狀態 | 最多一個 reserved，唯一有效持久化作業；另一請求可見 in_progress 或已完成 ready，不要求兩次 HTTP 都顯示 reserved。最終只一份檔；重啟測試網站後仍能讀回作業／綁定 | 正式 Store、dev migration、併發執行及建檔授權；假 Store 不構成證據 |
| S06／A_LEAD＋Liana | 在受控伺服器 runner 分別注入「取得 ID 後初始化失敗」「complete 未提交」「提交成功但回應遺失」；核對狀態後再次呼叫核心 | 已知 ID／stage 保留，未核實時 needs_review，不再次建立；若同社團／同作業／同 ID 已精確讀回完成，既有核心允許 ready，這與未提交失敗分開記錄。證據只留 stage／布林值／計數 | 尚無經核准的真服務故障 runner；不可為此新增公開模擬 API 或生產測試開關 |
| S07／A_LEAD＋Liana | 由受控伺服器 runner 模擬 Google 建表回應遺失且 ID 不明，重啟後重查並再次請求；記錄未決仍阻擋 | 持久化未決／needs_review，不自動 retry／release；人工核對保留可追查依據。只斷瀏覽器網路不能證明伺服器沒收到 Google ID | 故障 runner；not_found_after_wait 的證據充分性與處理資格須先確認，不能因逾時／單次查不到就解除 |
| S08／A_LEAD、B_LEAD | 先確認兩身分各自讀到自家綁定；A 呼叫狀態 API 加偽造 query、header，並對建表 POST 送 B 的參數。POST 使用 A 已綁定 fixture，避免產生新檔 | 狀態 API 任意 query →400 invalid_request；自報 header 不改 Session；建表只採可信 A 身分，忽略偽造 body 也可，絕不能使用 B 綁定／憑證。匿名自報角色仍 401。紀錄隔離布林值，不貼 B 的真 ID | 兩個已綁定社團及獨立 Session；只有一個社團不能完成跨社團 E2E |
| S09／A_LEAD＋Liana | 分開驗證 revoked、missing_scopes、temporary_failure；真撤銷只對可棄置社團、在 happy path 後另行授權執行 | 狀態入口 revoked／scope 不足為409 authorization_required，暫時失敗為503 unavailable；建表入口 token 取得失敗為303 sheet_error=authorization_failed。無新檔／業務綁定，不回傳憑證。provider 可能按既有設計更新授權狀態，此不等於業務寫入 | 真故障注入與恢復方案；D-029 仍擋重連，不撤銷日常帳號授權來做測試 |
| S10／A_LEAD、A_MEMBER | 已完成綁定後登入呼叫 GET 狀態入口；再對可棄置 fixture 核對缺欄／改序的失敗情境 | 五頁標題引用 schema，正常200且 JSON只有 status:ready；錯欄409 schema_mismatch，不回傳任何儲存格／ID。正常回應 private,no-store 並 Vary:Cookie。不讀資料列、不自動修表 | 讀取 PR、真綁定、可讀 OAuth；改標題屬另外授權的測試資料操作 |

必要時用瀏覽器 Network 只查看 Response／HTTP status；不得複製 Request Headers、Cookie 或 OAuth URL。
前後檔案／作業數量、固定拒絕回應與離線零呼叫測試是不同證據；若缺少服務端觀察，就把相應 check 留 null，
不要用「頁面沒變」或「Drive 暫時沒看到」宣稱已證明零寫入。三個 check 沒有全核對，不填 pass。

## 5. 既有 Neon 檢查的限制

[c1917ef 的 db-check-provisioning.ts](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/scripts/db-check-provisioning.ts)
已有真 dev 的權限、reserve／complete、半成品、不明結果、跨社團、唯一／狀態約束，以及兩條連線 reserve／重新連線的檢查。
`npm.cmd run db:check` 會執行這些測試，Google 部分是假函式；多數交易 rollback，併發測試會真正寫入後刪除測試帳號／社團。
**它不是離線指令，也不是完整 Google E2E，本輪未執行。** 先由 Liana 確認目標 dev、schema、寫入／清理授權，再決定執行。

此腳本另有正向案例「建立滿 10 分鐘仍查不到檔案：可以解除」，現有 Store 接受
`evidence:not_found_after_wait` 的開發者聲明；SQL 不會驗證 Drive 查詢是否充分。
這是 S07 的審查阻擋，不是本文件授權的恢復步驟；不能拿 db:check 通過宣稱此產品規則已核准。
本輪不呼叫 releaseProvisioning／bindReviewedSpreadsheet、不改 Store 或 migration。

### S07 安全阻塞：正式 E2E 前必須修正

已唯讀核實 `provisioning-store@c1917ef`：

- [store.ts:284](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/lib/provisioning/store.ts#L284) 檢查社團／作業一致、狀態為 in_progress 或 needs_review，以及處理人／說明非空。
- [store.ts:331](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/lib/provisioning/store.ts#L331) 對 not_found_after_wait 只再要求沒有已知 spreadsheet_id，便可寫入 released；不呼叫 Drive、不驗證查無檔案的證據，也不確認原 Google 請求已終止。
- [migrations.ts:171](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/lib/db/migrations.ts#L171) 的 trigger 加上建立滿十分鐘限制；非空的處理人文字不等於已驗證的處理資格。
- [db-check-provisioning.ts:353](https://github.com/Lianalalala/sponsor-mate/blob/c1917efc3702c2210ef49d61e94c0364e048d0b4/scripts/db-check-provisioning.ts#L353) 明確把這條解除路徑當成可以通過的正向案例，沒有實際查 Drive。

因此在既有檢查通過後，十分鐘加上呼叫者的「查不到」聲明就足以解除。
原 Google 建表仍可能稍後完成；解除後允許新作業會有重複建立檔案的風險。
此項列為**正式 E2E 前需要修正的安全阻塞**，交由 Liana 與蘇確認安全恢復契約後修正，不能以備註或人工提醒替代程式修復。
本輪只記錄問題，不修改 Liana 的程式／測試／migration、不試跑解除；未修正前不執行 S07 解除／重建路徑，也不宣稱 S01～S10 整體通過。

## 6. 離線指令與證據紀錄

以下指令**不載入環境檔、不呼叫服務**；在本準備分支執行。正式 E2E 時改用已整合、已驗證且乾淨的 commit。

```powershell
# 產生十項皆未測的模板；不自動將任何案例標成通過。
$testCommit = git rev-parse HEAD
$evidencePath = Join-Path $env:TEMP 'sheets-neon-e2e-evidence.json'
node scripts/sheets-neon-evidence.ts --commit $testCommit |
  Set-Content -LiteralPath $evidencePath -Encoding utf8

# 人工填寫、遮蔽與核對後，檢查格式。只接受 JSON，不載入 .env.local。
node scripts/sheets-neon-evidence.ts --check $evidencePath

# 既有相關離線測試（不重寫產品測試）。
node --test lib/sheets/__tests__/provisioning.test.ts lib/sheets/__tests__/create-spreadsheet.test.ts lib/sheets/__tests__/connection.test.ts lib/sheets/__tests__/connection-db.test.ts lib/__tests__/club-access-token.test.ts
```

如需記錄單元測試證據，產生模板時加 `--mode offline`；真 Neon＋假 Google 用 `--mode neon_dev`，
不得轉寫成 controlled_e2e。部分子案例分別使用不同 JSON 檔，不能用 S06 一種失敗取代所有變體。
本輪準備檔案尚未提交；基底 SHA 不包含未提交的輔助工具，不能用這份模板冒充已保存的整合成果。

JSON 固定 schemaVersion=1、scope=S01-S10、Asia/Taipei；result 為 not_run／pass／fail／blocked，
操作者只有 SU／LIANA、身分只有上述四代號，執行時間用 ISO 8601（含 Z 或 +08:00）。
checks 名稱與本表通過條件對應：true 已核對、false 不符合、null 未核對；pass 須全 true 且有時間／身分／遮蔽證據參照。
每個編號對應人工審查後的檔案，工具不檢查截圖實際內容、證據真偽或服務是否真的執行，格式通過不等於 E2E 通過。
失敗記錄至少一個 false 及 GitHub Issue 數字；修正後用新 commit／新紀錄重測，不覆蓋原本失敗證據。
阻擋用 unmerged／environment_missing／migration_pending／identity_missing／fault_injection_missing／recovery_undefined／not_authorized，
未執行者 executedAt 保留 null；詳述放在受控人工紀錄，勿新增自由文字欄位。

## 7. 現在可以做與必須等待的事

- **現在可執行**：S01～S10 相關既有離線測試、c1917ef 的三檔離線測試、證據模板與格式檢查。
- **需 PR／共同環境**：S01～S05、S08、S10 的完整正式入口；S09 的正式錯誤接線。都還需要 dev、身分、OAuth 與另行授權。
- **額外阻擋**：S06／S07 的受控故障 runner，S07 not_found_after_wait 放行機制的安全修復，S09 可安全撤銷及恢復的測試帳號／D-029。
- **本輪不做**：真 Google／Neon、migration、正式故障測試、收工／Notion 更新、Commit／Push／Merge。
