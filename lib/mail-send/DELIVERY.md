# Gmail 寄送與④回寫

本次契約更新基底：main `96999fe`；PR #20、#24、#25 均已合併，不再使用 Draft／Stacked PR 的舊基底。
提交前已 fetch 並核對 Liana 新增的 `flow-e2e@37c8e8e`：有 onboarding／頁面整合，尚無寄送 Attempt／Outbox Store；Token Provider 原始檔與 main 相同。本輪未合併或修改該分支。
沒有公開寄送 API、Server Action、前端頁面、OAuth 實作、migration 或正式 Neon 實作。

## 伺服器入口與順序

正式服務只從 `delivery.ts` 的 `server-only` 入口匯入工廠；內部檔案供測試直接匯入。
這不是 `use server` 函式，不會讓前端直接取得寄送能力。Session 與 worker 身分須由正式服務驗證。

`交易A reserve/commit → takeSendAttemptForDispatch → beginGmailHttp/commit → Gmail HTTP最多一次 → 交易B sent＋pending outbox/commit → ④worker`

`createRegisteredGmailAdapter` 重用 PR #24 的 `RegisteredGmailAdapter`、`MailSendAttemptStore`、
`RegisteredMailDispatch`、`SendAttemptExecution` 與 `GmailSentEvidence`。
只接受 attemptId 與後端 Session；拒絕額外 payload、裸草稿、prechecked 或呼叫端傳入的 Dispatch 封包。
take 之後重新讀作業，核對 execution／version／社團、凍結快照 SHA-256 與 Message-ID。
附件與 Token 準備後再核對作業仍是同次 sending；已恢復為 unknown 者不開始 HTTP。
這不能原子鎖住外部 Google 請求；人工核對仍須考慮已發出的請求可能遲到完成。

Adapter 直接注入 `getAccessToken(clubId)`；④ Worker 另注入 `getSpreadsheetId(clubId): Promise<string|null>`。
`club-delivery-deps.ts` 的正式 server-only 接線重用已合併的 `getClubTokenProvider()` 與 `readClubSheetBinding()`。
Adapter 不讀 cookie、Session、環境變數或 Neon；Session 參照只交給可信 Store 重查，社團只從已授權 attempt／outbox 取得。
`ClubSenderSource.loadSender` 從同社團 `club_connection` 的 Google 身分取得 From，不能採用前端輸入。
Token 與附件來源都以成功 Dispatch 的 clubId 查詢，不以請求 body 推導社團。

## Liana 雙交易與結果接線

| 階段 | 必須完成的事 |
| --- | --- |
| 交易 A／`reserveSendAttempt` | 鎖 club，重查 Session／目前能力／核准指紋／E01／E02，**在鎖內重跑完整 `checkMailSendPreflight`**，再做 `checkAttemptReservation` 的版本／額度／去重檢查；每日30封、原子保留額度及新增 sending。只有 commit 確定成功才能 Dispatch |
| 原子領取／`takeSendAttemptForDispatch` | 一次性領取原 executionId／executionVersion 及核准不可變郵件；不能因租約到期重新領取 |
| `beginGmailHttp(execution, session)` | 短交易重查目前 Session／能力／綁定／版本與五分鐘時限，原子且不可逆保存 HTTP 開始權已消耗；commit 結果不明不呼叫 Gmail、不再授權 |
| 交易外 | Gmail fetch 最多一次；所有資料庫交易已結束，沒有 transaction callback 包住網路操作，也沒有 refresh-and-resend 或 SDK 重試 |
| 交易 B／`markSendSent` | 核對原 execution／真實 API ID，以目前版本 conditional UPDATE 為 sent，**同交易**保存成功證據／時間、固定 mailId、社團及 Sheet 綁定與唯一 pending outbox；任一部分失敗整筆 rollback |
| 交易 B commit 不明 | 不再 Gmail、不回滾 sent；若未保存則 sending 嚴格超過五分鐘轉 unknown，或從已持久化的確定證據繼續核對／補償 |

`checkAttemptReservation` 不是完整 Preflight 的替代品；Liana 必須在交易 A 用同一鎖內可信資料呼叫完整 Preflight。
Liana 已確認未決只阻擋同草稿，unknown占額度；confirmed_not_sent→failed＋resolution並釋放額度。可信Attempt快照是唯一正式額度來源。SQL、Migration、鎖順序、正式 Store 由 Liana 實作，沒有另造 Neon 模型。

### invalid_grant 的寄前證據

既有 Token Provider 只在真正收到 Google Token Refresh `400 + invalid_grant` 的分支留下不可序列化、同社團的來源記號；
已保存的 revoked、任意 new ClubTokenError、Google 5xx 內的 invalid_grant 字串、網路錯誤都不能冒充。
Adapter 只在 Token 載入的 catch 產生 `PreDispatchNotSentEvidence`，live 證據另外綁定 attempt／club／executionId／原version。
`markSendPreDispatchFailed` 必須在鎖內同時呼叫 `verifyPreDispatchNotSentEvidence` 並確認目前仍是同次 sending、**HTTP開始記號為false**，才能 failed。
這不是 Gmail 4xx，也不使用 GmailNotSentEvidence。HTTP已開始的逾時／不明一律 unknown。

來源記號與證據是同程序 live 後端能力，不可透過 JSON／queue／RPC 重建。Store 先核對，再於同交易保存固定原因、execution 綁定與未開始記號；
若跨程序或重啟後只有序列化錯誤，維持 unknown，由 Liana 的持久化證據機制接線，不能信任自報旗標。

### 遲到成功與版本

`PersistedSendDispatch` 保存原始 executionId／executionVersion、不可逆 httpStarted 及可信 resultVersion。
五分鐘恢復只推進 attempt.version／resultVersion，不改原 execution 身分，也不開放新 HTTP。
`checkGmailSentTransition` 僅核對純條件；DAL 須在交易 B 獨立載入此記錄，以當前 attempt.version 作 CAS，同時檢查原 execution、HTTP開始記號、status 與 resolution。

- 同次 sending→sent；或同次 unknown、resolution=NULL、目前 resultVersion 未被其他變更取代時 unknown→sent。
- 不把 worker 帶來的原version改成新version；不取消版本檢查，不允許任意版本變化或另一個 execution。
- 已人工處理時不覆寫，原子保存不含正文／Token的衝突事件，回 resolution_conflict；需要人工核對。
- 相同 execution＋API ID 重放只讀回既有 sent，不能增加版本或第二筆 outbox；不同 ID 拒絕並交人工核對。
- ④ `SentMailSnapshot.dispatch` 必須是交易 B 保存的 execution／HTTP記號／sent結果版本，不能用 `attempt.version===execution.version+1` 推測成功；遲到結果會經過更多版本。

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
Worker 在建 Client、各次讀取、beginAppend 前及 append 前重取 `getSpreadsheetId(execution.clubId)`，必須與持久化 outbox 的 club／Sheet／execution 一致；null或不符回 binding_conflict，停止寫入。
此重查不是跨資料庫／Google 的分散式鎖。正式 claim／beginAppend 仍須同交易重核綁定；修改社團 Sheet 綁定的服務必須與未完成工作協調，不能以這次重查聲稱消除所有競爭。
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
2. 已合併 Token Provider 的接線已提供；Liana 仍須提供同社團 `ClubSenderSource`、可信 Session／能力及 worker 呼叫邊界，fetcher 必須單次、不重試。
3. 可信不可變附件 manifest／bytes resolver 與既有受控內容版本參照。D-032 的 Drive 封存仍待定，未實作。
4. D-033 Neon Store 的真正單次 Dispatch、sent＋outbox 同交易，以及本文件的 MailWritebackStore 鎖定／唯一性／版本控制。
5. 真實 Neon dev 的併發、持久化、commit 回應不明測試，以及受控 Gmail／Sheets E2E；自訂 Message-ID 是否保留仍待實測。
6. 實作已確認的人工 unknown 結論：confirmed_not_sent→failed、confirmed_sent→sent，保留 resolution 與衝突事件，禁止舊 worker 覆寫。

官方格式參考：[Gmail MIME 與 base64url](https://developers.google.com/workspace/gmail/api/guides/sending)、
[Gmail send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send)、
[Sheets append](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append)。

本輪新增的離線案例另見 `__tests__/dispatch-results.test.ts`；Fake 只驗證契約與故障路徑，不證明正式 SQL 的 rollback、鎖、唯一索引或跨程序冪等。
正式 E2E 前，Liana 至少須完成上述交易 A／B、beginGmailHttp、markSendPreDispatchFailed、原 execution＋resultVersion 的 CAS／衝突事件、sent＋唯一 outbox、claim／beginAppend 的實際持久化，並接妥可信附件／內容版本參照。
