# sponsor-mate 路線圖

這裡記錄 MVP 之後要做、但現在還沒做的功能。功能細節以 Notion 的系統架構與決策紀錄為準，開始做之前先確認。

## 未來更新

- **組員新增廠商**：開放組員自己把新廠商加進廠商名單；目前只有公關長能新增，「成員與權限」頁先顯示停用的開關＋「即將推出」。
- **回信判讀**：Agent 讀廠商回信、建議更新往來狀態並產生確認卡（已有 `agent-reply-judgment` 分支）。
- **催信規則**：之後定天數與次數，由程式計算，Agent 只負責擬稿。
- **往來紀錄「負責組員」回寫**：把 Neon 的分配同步回社團試算表，方便換屆交接。
- **每日摘要 Email**：每天早上寄「今天待辦」給組員。
- **Agent 成果統計**：設定頁列出 Agent 這週擬了幾封、分配了幾家，可直接用在期末報告。
- **轉移公關長**：讓公關長把角色轉給其他成員（待 Liana 決定做法）。

## 內部整理

- **整理元件 API**：Button 支援尾端圖示、Card 加 footer、Field 支援一般 children，新增檔案上傳按鈕（FileButton）與沒有 role 的 Callout。
- **工作環境整理**：刪除 worktree 工具留下的空分支 `worktree-agent-*`、移除沒用到的 `app/sign-out.tsx`、修正 `scripts/diag-club-token.ts` 的 lint error。

來源：`docs/ACCEPTANCE-UX-FLOW-20261215.md` 的「後續工作」、`docs/GOAL-FIX-20261216.md` F5。
