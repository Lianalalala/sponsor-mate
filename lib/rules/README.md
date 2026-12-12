# 規則引擎（純函式）

依據：系統架構的寄信模組、D-004、規則引擎 Task（2026/11/15 截止）。

- https://app.notion.com/p/3f42685d1879816e8378dd53a127cb8b
- https://app.notion.com/p/3f42685d187981d48ab0c18c2caffeea
- https://app.notion.com/p/3fb2685d187981f7aa1ffa2f6126e603

從 `lib/rules/index.ts` 匯入。沒有網路、環境變數、系統現在時間、AI 或資料庫依賴。
輸入不會被修改；時間由 `now` 提供，必須是含秒與 Z／±HH:mm 的 ISO 時間。
所有日曆天與每日額度使用 `Asia/Taipei`，不是電腦本機時區，也不是滿 24 小時。

## 輸入與③④的關係

- `Correspondence` 對應③：`id`＝往來ID、`vendorId`＝廠商ID、`eventId`＝活動ID。
- `MailRecord` 對應④：`id`＝信件ID、`correspondenceId`＝往來ID，另含方向、類型、寄送狀態、時間及 Gmail Message ID。
- `clubId` 由呼叫端從可信的社團資料綁定提供；不是新增 Sheets 欄位。規則中的篩選不能代替伺服器登入與權限驗證。
- 傳入同社團完整且最新的歷史，不能只拿第一頁、今天或某個活動的紀錄算社團每日額度。
- `processingDecision` 是內部語意：`continue`／`stop`／`needs_review`。
  停止追蹤（含限該活動）應對應 `stop`，空白或待確認不能當成 `continue`。
  這不新增正式下拉選項；接線時須明確對應③，不能直接套用未知用字。
- `contactStatus` 暫沿用既有清洗模組用字。只有明確「已寄出・尚未回覆」才產生一般催信候選；洽談／合作／未知狀態留給人工處理。
- `vendorStopContact` 是廠商層級；`hasUnhandledReply` 由人工處理回覆後的結果提供。
  不能因收到一封來信就認定回覆已處理；③顯示待處理時也不能用 false 覆蓋。

## 函式

| 函式 | 回傳重點 |
| --- | --- |
| `countSuccessfulSends` | 成功外寄次數、成功催信次數、最後成功時間、未決數、資料問題 |
| `daysSinceLastSuccessfulSend` | 上述統計加台灣日曆天差；無成功、無效時間或未來時間回傳 null |
| `classifyInvitation` | `initial_invitation`／`subsequent_contact`／`needs_review` |
| `evaluateFollowUp` | `recommended`、中文原因與代碼、寄信歷史 |
| `evaluateDailyQuota` | ④歷史估計／資料核對；可另提供 Attempt 快照，二者不相加 |
| `evaluateAttemptQuota` | 正式 Preflight／交易內共用的可信 Attempt 快照檢查，完整性／社團／日期不符則阻擋 |
| `toTaipeiDate`／`calendarDaysBetween` | 台灣日期／日曆天差；無效輸入回傳 null |

## 成功證據與上限

統計只採用「寄出＋成功＋非空且不以 `TEST_ONLY-NOT_GMAIL_ID-` 開頭的 Gmail Message ID」紀錄；
草稿、失敗、未決及補登來信不計。
同一信件ID或 Message ID 的相同證據不重算；矛盾紀錄回報 `issues`，不能當成可信零寄件放行。
成功證據存在但時間缺漏時，總次數仍計入，日期與當日額度需核對。
人工確認的外寄若缺 API 成功證據，暫回報待核對；人工補登外寄證據的正式支援仍須與團隊對齊。

成功紀錄若帶有上述測試前綴，不計入成功外寄、成功催信、最後成功寄件時間或每日成功額度，
並沿用 `missing_evidence` 回報資料核對問題，不新增寄送狀態。
該活動的 `classifyInvitation` 回傳 `needs_review`，`evaluateFollowUp` 不建議催信；
同社團完整歷史的 `evaluateDailyQuota` 會令 `requiresReconciliation` 與 `shouldPause` 為 true，
跨台灣午夜也不解除。不能因排除假成功而視為可以安全初寄或重寄。
活動統計及問題維持原有範圍；其他活動的問題仍會使整社團每日額度暫停，不影響其他社團。

本核心只排除這個已知測試標記，不連 Gmail 查證，也不推定其他任意非空 Message ID
就能證明真的寄送成功；正式成功結果的可信來源與保存仍由後端／DAL 保證。

追蹤設定一定由參數傳入。測試中的 `intervalDays: 3`、`maxFollowUps: 2` 只是暫定值，未建立正式預設。
間隔須為正整數，催信上限須為非負整數；零次表示不催信。
`maxFollowUps` 只計成功的「催信」，首次邀約不算，故首次 1 封＋催信 2 次共 3 封。
「其他外寄」計入成功總數、每日額度及最後成功時間，但不當成催信。

每社團每日 30 封包含 sending／unknown 的占用；29 封成功＋1 封待確認時，`remaining=0`、`shouldPause=true`。
少量未決會令 `requiresReconciliation=true`，但不會單獨令 `shouldPause=true`；只阻擋相同 clubId＋draftId，跨 revision 亦同。
資料完整性／成功證據異常仍須暫停核對，與個別未決不同；confirmed_not_sent→failed 釋放額度，confirmed_sent→sent 不偽造 API ID。
正式 Preflight 和 reserve 只採 Liana Store 的 `source=mail_send_attempt`、clubId／台灣日期／used／complete 快照，不能與④相加。
未提供快照的 `evaluateDailyQuota` 是 `sheet_history_estimate`，不構成正式寄送授權；人工確認已寄出但缺 API ID 的④統計仍呈現需核對，不能反過來重算 Neon 額度。
資料異常時統計僅反映可確認部分，remaining 不代表安全可用額度。

## 接線限制

催信建議不代表允許直接寄信。接線後仍須逐封人工核准、核准版本檢查、完整寄前檢核與每日額度檢查。
活動期限的具體截止規則未定，本版未自行新增「活動前幾天停止催信」。
本版不預留配額、不實作原子化計數或持久化重入保護；兩個請求仍可能同時看到剩餘 1 封。
真正寄送的後端須在並行請求間保留額度、更新寄送結果並避免重複寄送。
回覆維持 D-004 人工補登，不使用 Gmail 讀信權限。

## 驗證（Windows PowerShell）

```powershell
npm.cmd test
```

`npm.cmd test` 與 `npm test` 使用同一個專案測試腳本，不需安裝新套件。
所有案例使用虛構資料及固定現在時間，不載入 .env.local、不呼叫外部服務、不花 AI 費用。
