# PR #31 整合候選與合併門檻

審查基準：main `96e378a4e8f34511e5c4b066070c56674600faf0`、最新 flow-e2e `0be8a1469ed8c687f9afa3e1b68dbfb8b3f75063`。後者已合入 main，包含 PR #29／#32；PR #20 已合併，不是阻塞。

本分支供審查，不直接改寫 Liana 的 flow-e2e，不執行 Migration／seed／Google 寫入。不代表 PR #31 已可合併或正式流程已完成 E2E。

## 本次修正

- 登入：沿用 Better Auth，request-time 設定檢查、安全 503／no-store、登入／登出錯誤恢復。五項 Production 設定與 Console 人工核對方式見 `PRODUCTION-AUTH-READINESS.md`。
- 導向：個人 Google 登入後 `/start`，根據正式 Session／Profile／角色／資料庫綁定判定下一步；`/start` 和 onboarding 加上 Suspense，配合 Next cacheComponents。
- Dashboard：使用現有 `getWorkspaceCatalog()` 讀取自己社團的①②③，顯示實際筆數及錯誤狀態。不載入 lead-page mock-data，不呈現假審核／假額度／假寄件成功。
- `/vendors`、`/activities`：後端驗證角色後轉到現有 `/workspace/vendors`、`/workspace/activities`，保留唯讀工作區的完整 Schema／關聯／隔離驗證。
- `/work`：正式權限入口連到既有資料工作區；個人派工、草稿、審核與寄送尚未接線，明確呈現狀態，不載入 member-page mock-data 或可變假資料按鈕。
- `/import`：保留 DWM 舊資料人工確認流程，由後端 Session／club binding／Token Provider 讀①②③並傳入既有預覽元件。沒有前端來源 ID、假成功或自動建表。側邊欄加入正式匯入與往來入口。
- 廠商匯入若 Sheet 已寫入但批次進度保存失敗，回 `502 write_unconfirmed`，不再回 `ok:true`，提示勿重送、交人工核對。
- Onboarding 的資料庫讀取失敗不再當成「可以建表」，交安全錯誤邊界處理。工作區讀前／讀後重驗包含 Better Auth user ID。
- 保留最新 flow-e2e 的首頁設計、CSS、Root Layout、Logo 合併結果；首頁只補 Suspense 包住 searchParams 與安全登入錯誤提示，修復本機 Build 阻塞。沒有覆寫 Liana 的設計或 SQL／Migration／DAL。PR #32 寄信核心維持 main 版本。

## 尚未通過的合併門檻

| 項目 | 證據與必要後續 |
| --- | --- |
| Production 登入 | 公開站仍為未設定／Auth 503。無 Vercel／Google Cloud／Neon Console 權限，五項存在性、Redirect URI、四個 Better Auth 表尚須人工設定／核對，不能猜哪一項缺少。 |
| PR #31 Migration | 001 保持 main；新增 002–006 涉及 provisioning、import_batch、Profile 與 members_can_send。未取得可信隔離 dev 的 Project ID／Branch ID／Endpoint 映射，未連線驗證，禁止直接在 Production 執行。 |
| 重複 Migration | 正常重跑必須經現有 Kysely Migrator 的 ledger／lock，已執行的 migration 會略過；各 `up()` 的 create/add 不是可手動重複跑的 SQL。需要隔離 dev 驗證「第一次成功、第二次無變更」、保留既有資料與唯一性／trigger。SQL 編譯測試不等於 PostgreSQL 驗證。 |
| Rollback | down 會 drop import_batch、user_profile、provisioning 與權限欄位，會遺失資料；不可用直接 rollback 當修復。先備份與前向修正計畫。Production apply 必須另外明確授權。 |
| 匯入讀寫競爭 | `lib/import/commit.ts` 與 `lib/vendor-import/http.ts` 先讀 Sheet／計算 ID，再 reserve。兩程序都可能讀到相同舊快照，其中一個等前者完成才取得新鎖，仍用舊列號／ID寫入。需 Liana 在取得持久化保留後重讀重算並確認版本／綁定，確保舊預覽不能覆蓋新資料。 |
| 廠商匯入批次 | 目前每次 request 以秒數產生新的 batchId，dryRun 與 commit 不綁固定內容指紋。應由可信持久化確認作業綁定同次批次與內容版本，讓重送可辨識；不能把「先查再 append」當跨程序冪等。 |
| 成員 DAL 權限競爭 | Server Action 有正式 Session／公關長檢查，但 `removeMember`、`setMembersCanSend` 與邀請 DAL 寫入未在同一交易內重查 actor 公關長權限。請 Liana 提供包含 actorUserId／clubId、鎖定並重驗權限的介面，再接線；不能僅依呼叫前角色。 |
| 設計差異 | Liana 最新合併選擇 flow-e2e 的 globals.css／首頁／只匯入廠商。此候選保留她的提交，另恢復 DWM 入口；與已合併 main 的品牌色／匯入產品取捨仍需團隊確認，未擅自覆寫 CSS。 |
| 真實 E2E | Google登入／Session持續／登出、兩角色／兩社團、建表／匯入、真實①②③讀取尚未完成。Google 寫入與 Production Migration 不在本輪授權範圍。 |

S07 修正已在最新 flow-e2e 的 provisioning store：不能用等待十分鐘且查不到的主張解除不明作業；本輪保留此限制。沒有新增公開寄信 API、Gmail Dispatch 或可繞逐封核准的 UI。

離線測試、本機 Build 與匿名 HTTP／瀏覽器檢查的通過，只證明對應本機條件。Preview Hobby 額度限制已確認，不重複排查，也不作為上述 Migration／資料一致性問題的替代理由。所有門檻完成前，不 Merge PR #31 或此整合候選。

本候選驗證：全專案 1,353／1,353、Next route typegen、TypeScript、Lint、Build、diff whitespace 通過。新增的回歸測試包含 Auth user ID 換人時丟棄快照，以及①已 append 後 advance／complete 保存失敗回502、不重複 append。匿名本機 HTTP 檢查16項通過（登入、onboarding、start、兩角色入口、唯讀工作區、匯入 API）；Auth 獨立分支另有 headless Edge 的離線錯誤提示檢查。真正 Google Session／Neon／Sheets E2E 未執行，不計為成功。
