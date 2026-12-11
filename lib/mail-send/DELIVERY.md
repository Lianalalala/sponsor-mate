# Gmail 寄送與④回寫

基底：Draft PR #24 `mail-send-attempt-contract@22e58ff`。
本分支 `mail-gmail-sheets-writeback` 的 PR 應先以 `mail-send-attempt-contract` 為 Base。
沒有公開寄送 API、Server Action、前端頁面、OAuth 實作、migration 或正式 Neon 實作。

## 伺服器入口與順序

正式服務只從 `delivery.ts` 的 `server-only` 入口匯入工廠；內部檔案供測試直接匯入。
這不是 `use server` 函式，不會讓前端直接取得寄送能力。Session 與 worker 身分須由正式服務驗證。

`Neon reserve → takeSendAttemptForDispatch → Gmail HTTP 一次 → Neon sent＋pending outbox → ④worker`

`createRegisteredGmailAdapter` 重用 PR #24 的 `RegisteredGmailAdapter`、`MailSendAttemptStore`、
`RegisteredMailDispatch`、`SendAttemptExecution` 與 `GmailSentEvidence`。
只接受 attemptId 與後端 Session；拒絕額外 payload、裸草稿、prechecked 或呼叫端傳入的 Dispatch 封包。
take 之後重新讀作業，核對 execution／version／社團、凍結快照 SHA-256 與 Message-ID。
附件與 Token 準備後再核對作業仍是同次 sending；已恢復為 unknown 者不開始 HTTP。
這不能原子鎖住外部 Google 請求；人工核對仍須考慮已發出的請求可能遲到完成。

Token Provider 結構相容於 PR #20 的 `ClubTokenProvider.getAccessToken(clubId)`；
它尚未合併，因此本分支只注入接口，不複製 OAuth、解密、換 Token 或資料庫程式。
`ClubSenderSource.loadSender` 從同社團 `club_connection` 的 Google 身分取得 From，不能採用前端輸入。
Token 與附件來源都以成功 Dispatch 的 clubId 查詢，不以請求 body 推導社團。

## MIME 與結果

- 主旨使用 UTF-8 RFC 2047 encoded words，按完整 Unicode 字元折行；拒絕無效 surrogate 及控制字元。
- 保留核准的 ASCII addr-spec To／Cc／Bcc，保守拒絕 display name、SMTPUTF8 或不支援的地址格式，不偷偷改寫地址。
- 正文只做 MIME 的 CRLF canonicalization，再 base64；整份 MIME 以 base64url 放在 Gmail `raw`。
- 附件逐一由 `AttachmentVersionSource` 載入。來源須獨立驗證同社團／draft／revision／fileRef／version，
  從可信不可變版本索引取得檔名、MIME type 與 SHA-256；不能直接採用下載回應自報的 checksum。
  本地另對實際 bytes 計算 SHA-256；任何缺件、未知版本、空 bytes 或 checksum 不符都不發送。
  UTF-8 檔名使用 RFC 2231 continuation；沒有以檔名代替附件的路徑。
- 使用作業已登記的 Message-ID，不假設 Gmail 保留；真正 API Message ID 與自訂 header 分開處理。
- 固定 POST `users/me/messages/send`，30 秒 timeout、redirect=error、cache=no-store；沒有 retry 迴圈。
  注入的 fetcher／外層服務也不得使用自動重試 wrapper 或 SDK。
- 成功 HTTP 仍須有有效 Message ID 才呼叫 `markSendSent`。逾時、斷線、5xx、壞 JSON 或無效 ID 進入 unknown。
  本輪沒有可信拒絕證據分類器，所以 4xx 也一律 unknown；不能憑狀態碼呼叫 markSendFailed。
- Gmail 成功後，Neon 保存拋錯或回報不明時只回固定失敗代碼，不再寄信、不嘗試將 sent 改回未寄送。
  回傳 ok 仍須檢查作業 status：unknown 不是寄送成功。

## 持久化交接：不能漏掉 outbox

`MailDeliveryStore.markSendSent` 延伸既有 Store 的責任：正式 Adapter 必須在同一筆 Neon 交易保存
API 成功證據、實際送達回應時間、sent 狀態、固定 mailId 與待回寫工作。不能先保存 sent 再靠記憶體 callback 建工作。
缺少 D-032 版本參照也要保留 pending 工作；不能因此回滾 sent 或再呼叫 Gmail。
新接口的 TypeScript 形狀／註解不能證明上述原子性；目前只有 Fake，尚未接進正式網站。

`MailWritebackStore` 是持久化工作與鎖定的抽象契約，沒有另建 Neon 表或修改 Liana 的 migration。

| 操作 | 正式 Store 必須提供的保證 |
| --- | --- |
| claim | 重新驗證 Session、目前社團與處理能力；同交易載入已保存 sent／API evidence、不可變版本、固定 mailId 與社團 Sheet binding；同工作只給一個 worker |
| beginAppend | 條件式核對 claimId／version／club／mail／attempt／Sheet，持久化 row SHA-256，原子且不可逆地消耗一次 append 權 |
| finish | 用同一 execution 做條件式保存 complete／pending／unknown／conflict；不能改變寄信作業 sent 或讓舊 worker 覆寫新工作 |
| 過期／恢復 | 曾開始 append 的工作只給 reconcile_only；lease 過期、程序中斷、finish 失敗或查無資料均不能重新授予 append |

至少需要 (clubId, mailId) 與 attemptId 唯一性，以及一致鎖順序。首次 claim 凍結完整列的 metadata，
beginAppend 後不得改成另一份 payload；任何變更或實體 Sheet binding 改動須停止並人工核對。
claimId 不是可提供前端重放的 token。工作時間、能力範圍、系統 worker 鑑權與實際 SQL 由 Liana 確認。

## ④ Mapper 與寫入

`mapSentMailRow` 只接受可信 DAL 讀取的 `SentMailSnapshot`。source／kind／evidence 字串均不能自行證明持久化或來源。
Adapter 須從實際已保存的 API 回應與 execution 取得證據，不能信任前端或重新合成成功 ID。
Mapper 重用 MailReview reconcile 與既有 envelope SHA-256，拒絕 sending／unknown／failed 及人工 confirmed_sent。

正式分頁與 25 欄只取自 `lib/sheets/schema.ts` 的 `SHEET_NAMES.mails`／`MAIL_COLUMNS`，順序由 columns.map 產生。
欄名「核准版本旨文」維持原樣，值使用核准 envelope 的可信 SHA-256。

| 欄位 | 來源 |
| --- | --- |
| 信件 ID／往來 ID／活動 ID | outbox 固定 mailId 與可信關聯；核對 attempt 的社團、廠商與活動 |
| 信件方向／類型／對方 Email／主旨 | 寄出、DAL 保存的類型、核准 To（多地址逗號分隔）、核准主旨；Cc／Bcc 留在完整受控版本 |
| 內容摘要／完整內容版本參照 | DAL 提供的摘要與已存在且經授權可讀的版本參照；不放完整正文、不假造 Drive 留底 |
| 附件檔名／參照／版本 | 同序、逐一版本鎖定的 manifest，多附件以換行對齊；沒有附件才留空 |
| 審核狀態／核准版本旨文／核准人／核准時間 | 已核准、SHA-256、可信核准事件的人與時間 |
| 寄送狀態／時間／Gmail Message ID | 已保存 sent 的成功、可信 API 回應時間、真正 API ID |
| 錯誤摘要／寄送操作人 | 成功列錯誤摘要留空，操作者取自已登記 binding |
| 建立人／時間、最後更新人／時間 | DAL 凍結的工作 metadata；重試不以新的時間改寫列內容 |

worker 先核對同一可信 Sheet 的③完整標題與往來 ID／廠商／活動關聯，再讀整個④，核對完整 25 欄標題與順序。
第一列是標題、第二列是說明；資料自第三列開始。不修改③的寄信次數、最後寄信時間或其他欄位。
同 mailId 的完整列相同視為已完成；不同結果、重複 ID、超出欄數或關聯不明均停止。
先成功持久化 beginAppend，才使用既有 Sheets Transport 的 RAW append。完成回應的列號須在第三列之後，
並再次讀回確認唯一相同列，才保存 complete。

寫入逾時、5xx、錯誤 Sheet 回應或缺少回應時保存 unknown。之後只重新讀取；唯一相同列才可完成。
查無資料不能排除原 Google 請求遲到，所以保留 unknown，不再次 append。這是保守停住，不是自動補寫策略已定案。
如果錯誤發生在任何 append 開始之前（例如版本參照缺少），保留 pending 供日後補齊後處理。
header／關聯檢查與 HTTP 之間，公關長直接編輯 Sheet 的競爭仍無跨 Google／Neon 交易保證；讀回可偵測部分衝突，
正式發布前仍須確認人工編輯與工作鎖的操作規範。

## 離線驗證與尚未完成

測試使用既有 Fake Attempt Store、獨立 Fake outbox、固定時間、Fake Token Provider、Mock Gmail HTTP、
Fake Sheets Transport 及注入 Mock fetch 的正式 Sheets Transport；global fetch 在新測試中被禁止。
Map／單程序序列只能示範契約，不能證明跨程序唯一性、SQL 隔離、rollback 或持久化。
沒有真實 Google／Neon／Gmail／AI 操作，不新增 scope，不操作正式資料庫或環境變數。

Liana 須提供：

1. 正式 Session／worker 授權、D-034 能力與社團 DAL。
2. PR #20 Token Provider 與同社團 Google 寄件身分；fetcher 必須單次、不重試。
3. 可信不可變附件 manifest／bytes resolver 與既有受控內容版本參照。D-032 的 Drive 封存仍待定，未實作。
4. D-033 Neon Store 的真正單次 Dispatch、sent＋outbox 同交易，以及本文件的 MailWritebackStore 鎖定／唯一性／版本控制。
5. 真實 Neon dev 的併發、持久化、commit 回應不明測試，以及受控 Gmail／Sheets E2E；自訂 Message-ID 是否保留仍待實測。
6. 人工 unknown 核對與補償操作規則；未決寄件全社團暫停及 confirmed_not_sent 映射仍待確認，不在此放寬。

官方格式參考：[Gmail MIME 與 base64url](https://developers.google.com/workspace/gmail/api/guides/sending)、
[Gmail send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send)、
[Sheets append](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append)。
