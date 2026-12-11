# 2026/12/11 中午交接（蘇）

使用者要求下午額度恢復後再繼續；本次只同步、保存與更新進度，不啟動下一項開發或真實服務操作。

## 已保存與驗證

- main：`e3c5a22d472b982d63545524321bc1bee6053de5`，包含 [PR #29](https://github.com/Lianalalala/sponsor-mate/pull/29) 的工作區、[PR #27](https://github.com/Lianalalala/sponsor-mate/pull/27) 的 Logo 與 [PR #28](https://github.com/Lianalalala/sponsor-mate/pull/28) 的品牌配色。
- 工作區原始 Commit：`ba319414917cf546bfa02fff5b1df6d9174b1803`，已推送 `club-data-workspace`。首頁 → `/workspace`，兩角色可正式查①②③、搜尋、活動篩選、分頁、詳情；無新增／編輯、④⑤讀取或寄信入口。
- 同一產品程式版本：1,129/1,129 離線測試、TypeScript、Lint、Build、Diff 通過；三個清單的320／390／1280px離線瀏覽器檢查與未登入導向通過。合併 main 的 Vercel [回報 success](https://vercel.com/acme-b1f6/sponsor-mate/CbgppmcZV8DTMtdvEMWUbCXrStRd)。未取得真實 Session→Sheets E2E 通過證據。
- 全站13項功能與角色驗收矩陣：[mvp-readiness.md](./mvp-readiness.md)。原先未提交的盤點已在此修正至最新實況；舊的四表／只限公關長原型不應再當作目前實作。

## 本機接續位置

原本 OneDrive 專案仍是舊 main 且有受保護的 `globals.css` 修改，不在該目錄直接 pull、reset 或還原。`.env.local` 不複製、不輸出、不提交。

- 最新 main 程式＋本交接文件的隔離 worktree：`C:\Users\su611\AppData\Local\Temp\sponsor-mate-handoff-20261211`，分支 `mvp-handoff-20261211`。
- 工作區功能 worktree：`C:\Users\su611\AppData\Local\Temp\sponsor-mate-club-data-workspace-20261211`，分支 `club-data-workspace`。
- Liana 前端檢視用 worktree：`C:\Users\su611\AppData\Local\Temp\sponsor-mate-liana-review-20261211`，detached `49331d6`。含她的公關長／組員頁及 sidebar，仍是 mock-data；不可對外當成正式功能。
- `git fetch origin` 已抓回全部遠端分支。三個異常舊 worktree、4筆stash、原CSS與備份保留；未清理或恢復任何舊工作。

## Liana 的遠端進度（已抓回，合併狀態逐項註明）

| 分支／SHA | 現有內容 | 下午先核對 |
| --- | --- | --- |
| `lead-dashboard@49331d6`、`member-page@408483a` | 角色首頁／共用 sidebar／卡片，使用 mock-data | 可重用外觀與元件，先替換成正式資料服務，不啟用 mock 寄件／審核動作 |
| `provisioning-store@ddb2985` | Neon 建表保留及正式入口；12/11 移除 S07 `not_found_after_wait` 解除路徑 | 修正已在分支，不等於已部署／真實驗收；unknown ID 保留 needs_review，檢查人工恢復證據 |
| `import-write@8719480` | 匯入 commit API、BatchStore、頁面、DAL／migration 程式 | 尚不包含上述 S07 修正；檢查可信來源、批次／ID／版本保留、部分寫入及競爭；不直接接前端 write-plan 或重做一套 |
| `ai-byok@fcc002f` | 三家 Provider／加密與驗證元件 | 正式社團 key DAL／設定仍需接線；套件有差異，安裝前依規則確認 |
| `draft-generation@7567461` | 公版草稿核心，祖先關係已確認在 main | 不是正式編輯／Neon版本保存／審核頁，不必再合併同一核心 |

## 下午最短接續順序

1. 讀 AGENTS.md、Notion 最新紀錄，`git fetch origin`，核對 main／工作樹與對方新增提交；從最新 main 開小範圍分支。
2. 先審查 Liana 既有 `import-write`／`provisioning-store`，確認可安全整合的最小差異與 S07 修正，不在本次同步時合併未審查程式。
3. 完整優先流程：登入 → 正式綁定資料庫 → DWM 上傳與人工確認 → 可防重複的正式寫入 → 工作區①③讀回。缺正式接口就列出具體差異；不要平行重做 Neon／OAuth／DAL。
4. 若環境尚未就緒，先完成①②新增編輯／③更新的安全接口審查：Session 定社團、欄位白名單、固定ID、expectedRevision、持久化作業／鎖、未知結果核對及稽核。讀取時的列號不是寫入授權。
5. 寄信維持逐封核准、Neon 原子 reserve、單次 Dispatch、unknown 禁自動重試；sent＋④待回寫工作需同交易保存。

未決：D-032 儲存／封存、未決寄件是否全社團暫停、confirmed_not_sent 映射仍待 Liana／團隊確認。Neon dev branch、受控測試社團、正式綁定與 OAuth 的可信證據需到位；沒有本輪授權的真實寫表、migration、seed 或 Gmail 寄信。

Notion：更新 Dev Log、office 接續事項與相關 Tracker 任務內容；完整流程僅為 In progress，未以離線測試冒充 Done，也不改 Liana 的截止日或正式決策。
