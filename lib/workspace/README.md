# 社團資料工作區

入口：首頁 → `/workspace` → `vendors`、`activities`、`records`。
沿用 [D-007／D-013／D-020／D-021／D-027](https://app.notion.com/p/3f42685d187981d48ab0c18c2caffeea) 與既有 Session、Neon、社團 Token Provider；未另做 OAuth 或資料庫模型。

## 正式讀取

1. Server Component 以 `getCurrentUser(headers)` 驗證個人 Session 和成員名單。未登入導向 `/login`；沒有社團或有效角色時不取 Google Token。
2. `readClubSheetBinding` 重用 `getDb()`，只查 Session 社團的 `club.id`、`spreadsheet_id`。沒有綁定顯示設定狀態，找不到社團則拒絕，皆不建表。
3. `getClubTokenProvider()` 以相同社團 ID 取得 Token，交給 `lib/sheets/index.ts` 的 Client。讀取器只開放 `readValues`，每次讀取重查 Session 與綁定；完成後再次核對 Session。Token 與 spreadsheetId 不傳到 UI。
4. 工作區只讀 `1. 廠商`、`2. 活動`、`3. 往來紀錄`。第一列完整欄序必須符合 `schema.ts` 轉出的既有 Columns，第二列保留為說明，資料自第三列起。空列跳過但 `sheetRow` 保留真實 1-based 列號；尾端空格補空字串，不重新編 ID。
5. 重複／缺漏 ID、超出欄位、損壞列、錯誤關聯及重複廠商×活動一律阻擋快照。③顯示名稱由已核對的 ID 查①②，保留原儲存格值供未來核對。Google 錯誤只轉成固定狀態，不回傳原始回應。

## 查閱權限與畫面

- 已授權組員與公關長均可經網頁查閱①②③必要社團資料（本輪 D-007 範圍），不把「負責組員」顯示姓名當成權限識別。
- 搜尋、活動篩選、每頁 25 筆、詳情及關聯跳轉。桌面表格、手機卡片。停止聯絡值不明時明示待確認。
- 僅接受 `q`、`activity`、`page`、`id` 顯示參數；不能指定 clubId、spreadsheetId、Token、Range。詳情 ID 必須存在於本次已授權快照。
- 未載入、授權失效及資料損壞不冒充空表／零筆；所有儲存格以 React 文字顯示，不執行 HTML、不開啟資料中的任意 URL。
- 不讀④或⑤，不提供 Sheet 原始連結，不提供新增、編輯、重寄或審核入口。公關長的既有匯入頁仍受 D-014 伺服器權限控制。

## 驗證與驗收界線

`npm.cmd test` 包含 Session／角色、綁定 DAL、兩社團並行隔離、正式 Transport 的 Mock GET、缺綁定與 404、授權／API 錯誤、空列列號、欄序、損壞資料與 XSS 安全顯示；不呼叫真實 Google／Neon。
另跑 TypeScript、Lint、Build。UI SSR 使用實際純顯示元件；瀏覽器離線畫面不代表正式登入／資料 E2E。

本輪未以正式 Session 連線真實 Sheet 驗收。可驗收條件：有效社團成員登入 → 看到自己社團的①②③ → 搜尋／篩選／詳情一致，另一社團不可見；撤權與未綁定狀態可辨識。需要 Liana 確認測試社團的正式成員名單、已完成的 `club.spreadsheet_id` 綁定、社團 OAuth 設定及三張表的正式標題／說明列；透過伺服器設定提供，不把任何憑證放進 PR。

## 下一輪寫入

先接可信後端的新增／編輯 DAL：依 Session 定社團與角色、驗證固定欄位、重新核對 ID 與列號、檢查預期版本、防止重複建立、保存操作人。不要把這次的讀取列號直接視為寫入授權；人工插列／編輯可能使其失效。與 Liana 協調持久化作業保留／鎖定及衝突核對，再加入①②新增、編輯及③合作進度更新。不能只用「先搜尋再 append」聲稱跨程序防重複。
