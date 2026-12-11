# D-033 寄送作業 Adapter 契約

本次更新基底：main `96999fe`（PR #20／#24／#25 已合併）。規格來源為 Notion Decision Log D-032／D-033／D-034 與 Liana 雙交易要求；
本文件與 TypeScript 型別供 Liana 審查實作，不是 Neon schema 或真實 E2E 通過紀錄。
D-032 仍待定；不決定草稿實際儲存位置，也不建立 migration、公開 API 或封存實作。內部 Gmail Adapter 與④ Worker 見 [DELIVERY.md](./DELIVERY.md)。

## 信任邊界與資料分層

| 型別 | 來源與用途 |
| --- | --- |
| `ReserveSendAttemptRequest` | 前端可提供 requestId／draftId／expectedRevision；不接受核准、角色、club 或 prechecked 當授權 |
| `SendAttemptSession` | 已驗證請求在後端取得的 Session 識別參照，不是 token，也不能從 body 讀取；Adapter 還須重查有效期與目前成員資格 |
| `CurrentAttemptActor` | 交易內取得的操作者／社團／目前角色與能力；D-034 的組員寄信總開關預設關，不由角色名直接推論 canSend |
| `CurrentAttemptMail` | 交易內重新讀取的目前草稿、審核、主檔／基準，以及目前／核准版本的可信 SHA-256 索引 |
| `AttemptTransactionSnapshot` | 在鎖內重查的資料與完整額度／防重複結果；locked_transaction 只是契約標籤，不能證明真的持有鎖 |
| `MailSendAttempt` | 原子登記且 commit 已明確成功後的作業識別／版本／狀態；不含信件內容，也不是寄送憑證 |
| `SendAttemptExecution`／`RegisteredMailDispatch` | 僅供可信 worker 內部使用的單次領取結果與凍結封包；禁止提供給前端或當成可重放 bearer token |
| 結果 evidence／`UnknownResolution` | 前者僅由 Gmail adapter 依實際回應產生；後者由後端保存目前公關長、處理時間及人工結論 |

型別、unique symbol、source、canSend 或完整性標籤均不是認證。正式 DAL 必須有 server-only 邊界，
從實際已驗證的 Session 取得參照，不能接受前端自行聲明的 sessionId、權限或 SHA。
`markSend*` 是可信 worker 內部接口，不得原樣暴露為前端可操作的 API。
`canReadAttempts` 是正式權限服務提供的能力；可見範圍須依 D-034 另行確認，不代表新增資料表欄位。

## 入口與 Preflight 銜接

1. 正式服務先載入可信資料，保存必要的審核失效結果，再呼叫既有 `checkMailSendPreflight`。
   只有 prechecked 才繼續；它沒有登記、鎖定或占額度，也沒有最終寄送許可。
2. 呼叫 `reserveSendAttempt(request, session)`。Adapter 在同一交易完成下節全部工作；
   可重用 `checkAttemptReservation` 核對交易內快照，但該純函式通過仍不代表作業已存在。
3. commit 成功後，將 attemptId 交給 `RegisteredGmailAdapter.sendRegisteredAttempt`。
   它每次都須在內部呼叫 Store 的 `takeSendAttemptForDispatch`，以條件式更新原子領取一次，
   重新核對 Session、權限與完整 binding，只載入登記時綁定的不可變核准版本。
   即使尚未執行恢復工作，領取時也必須阻擋已超過五分鐘的 sending，轉 unknown 等人工核對。
   不接受裸草稿、prechecked、任意 payload 或呼叫端提供的已領取封包。
4. 準備附件與 Token 後，以 `beginGmailHttp(execution, session)` 原子且不可逆地保存一次開始記號，commit 確定成功才呼叫 Gmail。
   HTTP 必須在交易外、最多一次、不重試。用原始 execution 回報結果；交易 B 以目前版本做條件式更新並同交易保存唯一④ outbox。
   提交或保存結果不明不得再次 Gmail；合法逾時恢復後的同次 unknown 可以接收遲到成功，條件見下表與 DELIVERY。

`takeSendAttemptForDispatch` 與 execution 是防重入的邏輯接口，不規定 SQL 欄位名稱。
正式實作仍須確保跨 worker 的單次領取、可信 worker 鑑權與不可重放的執行控制；單靠品牌型別不夠。
Fake 只在測試中使用；內部 Gmail HTTP Adapter 沒有公開寄送入口，尚未接上正式 Neon Store。

## reserve 的同一筆 Neon 交易必備行為

- 重新驗證 Session 仍有效、Email 已驗證、成員仍屬於該社團，以及目前寄送能力。
  前端不提供可信 clubId；查詢須用 Session／成員推導的社團範圍。
- 鎖定該社團的額度範圍（依 D-033 鎖 club 列），並確保草稿／核准及主檔版本在檢查到提交間不會失效。
  需配合相關更新者的鎖或一致的條件式版本更新，不能只讀後無條件插入。
- 重查目前草稿、核准 revision／digest 與審核紀錄；重用 `evaluateSendGuards` 檢查 E01／E02，
  不以 approved 字串代替完整核准快照比對。
- 以 `serializeDraftVersion` 的既有 v1 envelope／UTF-8 位元組計算 SHA-256，
  同時匹配可信目前索引與核准索引的 clubId／draftId／revision／digest。
  approved_digest 指目前草稿 envelope 的 digest，不是 review_event 檔案的 digest。
- 重用 `checkPreSend` 檢查最新參照、收件者、廠商、活動、附件及連結證據；保留 referenceRevision／vendorRevision 綁定。
- 上述核心檢查不能替代完整 Preflight：交易 A 必須在 club 鎖內使用最新可信資料重新呼叫 `checkMailSendPreflight`，額度只用同社團完整的 `mail_send_attempt` 快照。
- 用可信交易時間計算 Asia/Taipei 日期，取得同社團完整 used，占用包含 sent、sending、unknown，
  failed 不冒充成功。完整性未知、計數負數／非整數或日期不符必須阻擋；達既有 DAILY_SEND_LIMIT=30 時拒絕。
- 檢查 requestId 的冪等範圍、同封 sending／unknown 及已寄紀錄，再原子建立 sending 作業。
  重複請求不回傳可重新發送的 dispatch；任何讀取失敗或 commit 結果不明都不得直接呼叫 Gmail。
- 部分唯一索引須涵蓋同社團同 draft 的 sending／unknown，不只同 revision；
  最後一個額度的兩個不同草稿也必須互斥。ID、Message-ID 與版本約束須由可信後端／資料庫保證。

**Liana 已確認：未決只阻擋同 clubId＋draftId，跨 revision 的 sending／unknown 維持部分唯一索引。**
unknown 占每日額度；其他已核准草稿在剩餘額度內可繼續。額度不完整、不可信或已達30仍阻擋。
可信 Attempt 快照是唯一正式額度來源，不能再加④而重複計算；
正式服務不能跳過前置流程，或把 `checkAttemptReservation` 單獨當作送信授權。

## 狀態與結果契約

| 原狀態 | 可信事件 | 新狀態與限制 |
| --- | --- | --- |
| 無作業 | 同一交易檢查、占額度及 commit 成功 | sending；尚未領取不表示 Gmail 已呼叫 |
| sending | 單次領取封包 | 仍 sending；之後不可再領取 |
| sending | Gmail 明確回傳非空 Message ID | sent；禁止將同一封信再次 reserve |
| sending，HTTP尚未開始 | 同社團 Token Provider 實際 invalid_grant 的 live pre-dispatch 證據、同 attempt／execution／原version，且 Store 鎖內確認開始記號=false | failed；不偽造 Gmail HTTP 拒絕，不自動重試 |
| sending | 可信 Gmail adapter 核實拒絕回應、可確定未寄出，且證據綁定同次作業／execution／version | failed；HTTP 4xx 本身不足，只有新的明確請求才可重新核對，沒有自動重試 |
| sending | 結果回報只有狀態碼、自報旗標，或拒絕證據不存在／綁定不符 | unknown，回 evidence_invalid；不釋放額度或自動重試 |
| sending | 逾時／斷線／5xx／中斷 | unknown；不能改成確定失敗或自動重送 |
| sending | 後端時間嚴格超過 createdAt 五分鐘 | unknown；只恢復可核對狀態，不釋放或重新 dispatch |
| unknown，resolution=NULL | 原次已開始 Dispatch 的可信成功回應／API ID；原 executionId／executionVersion 一致、目前 resultVersion／CAS 未被其他結果取代 | sent；與唯一④ outbox 同一交易，不重新 Gmail |
| unknown | 目前同社團公關長確認已寄出 | sent，保存 confirmed_sent／處理者／時間 |
| unknown | 目前同社團公關長確認未寄出 | failed＋resolution=confirmed_not_sent；釋放該作業額度，保留仍有效的核准；再次寄送必須新明確請求並重查所有條件，不自動重送 |
| sent，未人工處理 | 同 execution／相同 API ID 的成功重放 | 讀回既有結果，不新增 outbox、不推進版本 |
| 已人工處理 | 原次遲到成功 | resolution_conflict；不覆寫，持久化人工核對衝突事件 |
| failed、其他 execution／版本或不同成功 ID | 舊／衝突結果回報 | state_conflict；不覆蓋既有結果 |

其他轉移一律拒絕。sending／unknown 在同封信的所有 revision 間都會阻擋新作業。
原始 executionVersion 不因恢復而更換；DAL 另外保存合法狀態轉移的 resultVersion。Worker 不得自行改版本來套用遲到結果。
confirmed_sent → sent＋resolution=confirmed_sent，不能偽造 Gmail API ID；人工結論後舊 worker 一律不可覆寫。
Fake 驗證已確認的映射，不能作為正式 Neon CAS／交易／跨程序唯一性已完成的依據。

GmailNotSentEvidence 的 rejectionEvidenceId 必須由可信內部 Adapter 取得，Store 獨立查驗相應的
已驗證回應證據與 attemptId／clubId／executionId／version／httpStatus；kind、ID 或 verified 標籤不是認證。
證據須能排除逾時、斷線、代理回應及仍可能完成的原請求；沒有這項依據就用 unknown。
本輪不實作回應分類器或證據儲存，不定義新資料表；參照解析、可信 worker 鑑權與保存方式由 Liana 接線確認。
新的 markSendPreDispatchFailed 須獨立驗證 `verifyPreDispatchNotSentEvidence` 的 live 能力以及持久化未開始記號；序列化／失去來源的錯誤一律不能當 failed。
有效 execution 呼叫 markSendFailed 但證據不足時，須原子轉 unknown 並回 evidence_invalid；
呼叫端不可重試 Gmail 或用同一 execution 覆寫，未知作業仍占額度。

人工 confirmed_sent 可沒有 API Message ID，不能捏造 Gmail ID；人工結論須和 API 成功證據區分，
後續④／統計如何呈現由 Adapter 與產品契約確認。本輪不把合成結果加入正式寄信歷史。
`recoverStaleSendingAttempt` 目前契約是經同社團公關長 Session 授權的單筆恢復；
未新增排程器。未來批次恢復的系統身分、鎖及權限須另行確認。

## Liana 實作前須確認的細節

1. 現有四張表的欄位／主鍵映射、revision 型別、作業 row version、單次 dispatch 記號及 requestId 的唯一範圍。
   這裡的 TypeScript 欄位是邏輯 DTO，不是 migration 提案；不修改已套用的 migration。
2. 權威額度來源與去重：既有成功歷史、API sent、人工 confirmed_sent 如何不重算；
   跨午夜送達、跨日 sending／unknown 占用、人工核對後的日期歸屬及鎖定順序。
   不確定時須回 quota_unconfirmed。Fake 以登記日統計 sent、保守計入跨日未決，只是測試 fixture，
   不能據此宣稱正式跨日 SQL 規則已定案。
3. 人工 unknown 結論已定案；Liana 實作 failed／sent＋resolution、額度釋放與衝突事件的原子保存。
   並確認人工核對的可信依據、原 worker／Gmail 請求是否仍可能完成，以及如何避免遲到結果與新作業互撞。
   版本檢查只防舊回報覆蓋，不能證明原 Google 請求沒有副作用；本輪不發明自動解除或重試政策。
4. 對已 sent 草稿改版再次寄送的產品語意尚未授權，本契約先拒絕；若要寄另一封，需先確認與新草稿的界線。
   已有可信證據的 failed（含人工 confirmed_not_sent）只允許新的明確請求重新檢查，不回復舊 execution、不自動寄送。
5. Session／成員／D-034 開關的交易內重新檢查方式、作業可見範圍，以及可信 worker／批次恢復鑑權。
6. 真 Gmail 錯誤分類、Message-ID 產生／是否保留、結果保存失敗與人工核對、D-032／④封存後續流程。

## Neon Adapter 的約束與鎖定交接

- 所有查詢、更新與外鍵關聯須限制同社團；作業、草稿版本及核准索引的社團綁定不得靠前端提供。
- reserve、dispatch、結果回報、人工核對、超時恢復與額度來源更新者須採一致鎖定順序。
  可供 Liana 審查的順序為 club 額度列 → 草稿／核准與主檔版本 → 作業列；正式 SQL 次序須與既有更新者一起確認。
- requestId 的社團冪等唯一約束，以及同社團同 draft 在 sending／unknown 的部分唯一約束，
  必須由資料庫實現；不能只先查再插，不能把 revision 加入未決唯一鍵而允許改版重送。
- 單次 Dispatch 須用不可逆領取記號及作業 version 的原子條件更新；結果僅能由可信 worker 以
  同一 execution／club／version／sending 狀態更新。人工核對或超時恢復後，舊 execution 必須失效。
- 鎖 club 後按可信 Asia/Taipei 日期讀取完整額度與去重歷史，同一交易檢查每日 30 封並保留 sending 作業；
  sending／unknown 占用不能釋放，跨日歸屬仍待確認。最後一個額度的不同草稿並發也不能超額。
- 插入與占額度要一起 commit／rollback；commit 結果不明不得 Dispatch。資料庫唯一作業不代表 Gmail
  天然冪等，仍必須有獨立一次性領取及禁止 HTTP／SDK 自動重試。這些均需正式 Neon dev 驗證。

## 離線驗證邊界

`__tests__/helpers/fake-attempt-adapter.ts` 只在測試使用 Map、固定時間及 Promise 序列，
重用上述接口／純檢查與既有核准、Preflight、序列化核心。組員 canSend=true 是明確授權的測試 fixture，
不是正式預設。測試不讀環境檔、不連 Neon、Google、Gmail 或 AI，不產生正式寄信成功證據。

涵蓋拒絕核准失效、停止聯絡、SHA 不符、額度／來源未知、同封及最後額度併發、單次領取、
成功／失敗／未知結果、人工權限、跨社團與舊 execution；另有 TypeScript 負向檢查禁止裸草稿／prechecked 交給 Gmail 接口。
記憶體序列不能證明真 Neon 的交易隔離、rollback、部分唯一索引、跨程序防重入或持久化。
正式 Adapter 仍須以相同情境在受控 Neon dev 驗證；未完成前不宣稱正式 E2E 或可安全對外寄送。
