# Liana 分支與 Beta 修補整合

基底：`mail-send-store@63fe8b2b2598adcf85ecac0996fdcf8527778175`。
此候選不是 main 發布，也不代表正式寄送已通過安全驗收。

## 本輪內容

- 補回 PR #36 的 reserve 後重新驗證身分、Sheet binding、①②③及計畫；保留現有 BatchStore，衝突零寫入並待核對。
- 復用 PR #37 的手動招商信，適配 `app/(app)/workspace` 路由群組與正式 CurrentUser ID。保留側邊欄、既有廠商新增／編輯頁；沒有建立第二套來源、OAuth、寄送 API 或草稿儲存。
- 兩個匯入頁接住 `needs_review`／`write_unconfirmed`、斷線及不完整回應，停止本頁重送；同時防止同頁快速重複點擊。這個 UI guard 不代表跨程序冪等，也不能解除持久化保留。
- 只有完整計數回應才顯示匯入完成。明確的寫前權限／資料錯誤仍保留錯誤狀態。

## 驗證與限制

- 整合候選全專案 1,518/1,518；Next typegen、TypeScript、Lint、Build 通過。
- 21 項本機 Headless Edge／Mock HTTP 檢查：招商信編輯與逐欄複製、地址人工確認、手機版，以及兩種匯入頁的待核對、斷線、不完整回應、成功與快速重複點擊；每個匯入案例只送出一次寫入請求。
- 沒有執行 Google／Neon 真實請求、Migration、seed 或寄信；瀏覽器證據為離線 fixture，不是外部社團實測。
- 未修改 `lib/mail-send-store`、Neon／OAuth／Migration、CSS、套件或原工作樹。

## 正式寄送發布前的阻塞

以下為基底現有實作的審查發現；離線測試全過不能抵銷這些風險。本輪不自行改寫 Liana 的持久化 Store。

1. `lib/mail-send-store/writeback.ts` 的 claim 在取得持久化 claim／lease 前先呼叫 `ensureSentRecord` 寫③。`record.ts` 是先讀再 append、ID 用目前最大值加一：兩請求都讀到空表可新增兩筆 `R-0001`。已以實際 helper＋記憶體 Sheets、交錯兩次讀取離線重現。
2. ③計數僅比較最後寄信時間。對同一廠商×活動依序補寫 A、B、重試 A，兩封信會計為三封；已用實際 helper 離線重現。
3. `reserve.ts` 的 `logSendError` 直接輸出外部 Error.message 的前 200 字。任意測試錯誤訊息會進入 log，沒有固定代碼白名單，不能保證排除憑證／正文／個資。
4. `resolveUnknownAttempt`、`recoverStaleSendingAttempt` 目前回 unavailable；正式 unknown 人工結論與背景逾時恢復仍缺接線。`markSendSent` 已使用 `checkGmailSentTransition` 處理遲到成功，不能把它誤列為缺漏。

Liana 最小接口調整：在任何③副作用前取得可信持久化工作所有權；對同社團／廠商／活動的③新增與更新提供跨作業協調；以 attemptId／jobId 持久化去重與不明結果核對，不能只比較時間。claim 及執行須綁定社團、Sheet、execution／version，舊 worker 被 fencing；不得在未核對不明結果時再次 append 或加次數。錯誤紀錄改固定代碼／受控欄位，不輸出原始 message／stack。

D-036 正式建表與 D-040 的③／額度／版本參照仍按團隊最新決策處理。本輪沒有將待決提案改為已確認，也沒有授權正式 Migration。安全問題修正、持久化與受控 E2E 證據齊備前，不將整個 mail-send-store 合併至 main。
