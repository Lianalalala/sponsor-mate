# D-033／④ Worker 接線與正式 E2E 門檻

本次以 Liana 最新確認的兩項 D-033 決策及 Neon 分工為準。沒有新增 SQL、Migration、正式 Store、Route、OAuth scope 或附件儲存位置。

## 額度與人工結論

- sending／unknown 只阻擋相同 clubId＋draftId，跨 revision 部分唯一索引仍由 Liana 實作；其他已逐封核准草稿在剩餘額度內可寄。
- unknown 占30封額度；confirmed_not_sent→failed＋resolution，釋放該作業占用，仍有效的核准不失效。新寄件必須新的明確 requestId、新作業並重跑全部寄前條件，不自動重送。
- confirmed_sent→sent＋resolution，不偽造 Gmail API Message ID；人工結論後所有舊 worker 不得覆寫，遲到成功保存衝突事件。
- 本④ Worker 處理可信 API 成功證據；人工 confirmed_sent 沒有 API ID 時，不能冒充 API 成功列。若收到此類工作，保存 needs_review，sent 不回滾；人工結論的其他回寫呈現不在本輪自行新增。
- 正式 `checkMailSendPreflight` 改為接收 `quota`，不再接收④歷史計算額度。`AttemptQuotaSnapshot` 必須包含 source=`mail_send_attempt`、clubId、台灣日期 date、used、complete。完整性未知、來源／社團／日期不符、計數不可信或已滿30均阻擋。
- Liana 在交易A鎖內查詢完整 Attempt 額度、重跑 Preflight／reserve；歷史寄件若需納入，須由 Store 可信整併去重，不能將④與 Attempt 直接相加。跨日未決的權威日歸屬也在此查詢處理，不以 UI 估計替代。
- `evaluateDailyQuota` 保留④核對／估計用途，未提供 Attempt 時回 source=`sheet_history_estimate`，不可用作正式寄送授權。核對需求、個別未決與全額度阻擋已分開；資料異常仍 fail closed。

## ④ kickoff

`delivery.ts` 的 server-only 邊界匯出 `createMailWritebackKickoff`；接線核心本身不讀 cookie、環境變數、Session cookie 或 Neon，不包含 Gmail 呼叫。

日後正式 Route Handler 在後端驗證 Session／權限後，可採以下順序（此例不是新增 Route）：

```ts
import { after } from "next/server";
import { createMailWritebackKickoff } from "@/lib/mail-send/delivery";

const kickoff = createMailWritebackKickoff({
  store: trustedKickoffStore,
  worker: trustedSheetsWorker,
  schedule: task => after(task),
});
const result = await gmailAdapter.sendRegisteredAttempt({ attemptId }, verifiedSession);
if (result.ok && result.value.status === "sent") {
  await kickoff.afterSentCommit({ attemptId: result.value.id }, verifiedSession);
}
```

`afterSentCommit` 排程前呼叫 `readCommittedOutbox(request, session, trigger)`，必須獨立讀到交易B已提交的 sent＋唯一 outbox，並重查目前權限／社團。只有 sending、沒有 outbox 或交易回滾都不得排程。Store 回 `CommittedWritebackJob` 的 jobId／mailId／clubId／spreadsheetId 必須來自持久化資料，標記本身不構成來源認證。

`scheduled` 只表示已交給注入排程器；after() 可能不執行、逾時或中斷，不能當可靠佇列。工作保留 pending，管理端日後經正式 Session／能力檢查後可呼叫 `retryWriteback`；該路徑只有④ Worker，沒有 Gmail 補償寄信。排程器失敗也不刪除 outbox。

worker 在實際執行時重新 claim／驗證權限，不依賴排程前快照。重複觸發由持久化 claim／lease／version 與不可逆 beginAppend 防重複，沒有記憶體去重冒充跨程序保證。lease 到期、finish 失敗、新 claim 都不能重授 append；曾 beginAppend 只能 reconcile_only。無法確認結果或衝突，`finish` 必須持久化 needs_review（見 `writebackPersistenceState`）；不能重設 pending 讓它再次 append。sent 永不因④失敗回滾。

## Liana 需提供的正式接口

1. `MailSendAttemptStore`：交易A權威 quota／目前角色／核准／E01 E02／完整 Preflight／唯一 request 與跨 revision 防重複；單次 take、beginGmailHttp、可信 markSendPreDispatchFailed。
2. `takeSendAttemptForDispatch`：從 immutable `mail_draft_revision` 載入 `RegisteredMailDispatch`，提供 source、version、approvedVersion（完整 clubId／draftId／revision／SHA）；不能載入可變草稿，不能只相信 approved 字串。
3. 交易B：可信 execution＋真實 API message.id，CAS sent＋唯一 outbox 同交易 Commit；resolution=NULL 的原次遲到成功可 unknown→sent，人工結論後衝突保存。Commit 不明不重寄。
4. `MailWritebackKickoffStore.readCommittedOutbox(request, session, trigger)`：只讀 committed sent／outbox，包含管理重觸發權限檢查；不得把它放在未提交交易內當成 after() 的許可。
5. `MailWritebackStore.claim`／`beginAppend`／`finish`：正式 claim／lease／CAS、唯一 mailId、不可逆 append 記號與 row SHA；unknown／conflict→needs_review，beginAppend 後只能核對。此 PR 只提供契約與 Fake，尚未實現跨程序冪等。
6. `getAccessToken(clubId)`、`getSpreadsheetId(clubId)`、`ClubSenderSource`、`AttachmentVersionSource` 與可信內容參照；沿用 `getClubDeliveryDependencies()` 的 Token Provider／Sheet binding 接線。clubId 從 Session／作業取得，前端不可指定。

## D-032 immutable 版本

ReviewDraft 附件可攜帶完整 metadata：fileName、contentType、byteLength、sha256；fileRef／version 一併進入不可變版本摘要。送審快照會拷貝並凍結 manifest，變更任一欄即使忘記增加 revision，也會使核准失效。

既有 v1 envelope 的無 metadata 資料保持可讀、既有位元組摘要不變；實際寄送有附件時必須有完整 manifest。舊版附件不能臨寄補值沿用舊核准，須形成新 immutable revision 並重新逐封核准。來源載入實際 bytes 後再次核對社團／草稿／revision／參照／版本／檔名／類型／長度與 SHA-256；不能信下載回應自己宣稱的新 hash。缺檔或不符不呼叫 Gmail。

bytes 存 Neon 或社團 Drive 尚未決定，本 PR 不選儲存位置、不做 Drive 封存。④同樣核對附件 manifest；缺少可信內容版本參照時仍保留待回寫，不能虛構留底成功。

## Message-ID 真實驗收（尚未執行）

保留現有自訂 RFC 5322 Message-ID 生成／保存邏輯。Gmail API 回傳的 `message.id` 是 Gmail 資源識別；郵件標頭 `Message-ID` 是另一個值，不互相替代，也不假設 Gmail 一定保留自訂標頭。[Gmail Message 資源](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages)

1. 先完成可信 Neon dev 身分映射與 Store／Migration 驗證、交易A／B、Session／權限、claim／lease、內容與附件 resolver；確認受控社團 OAuth 與測試收件人。
2. 取得另外明確的第一封真實測試寄信授權，確認該封完整版本已逐封核准，再走正式 reserve→單次 Dispatch→Gmail→交易B→④，不直接手動呼叫 Gmail 繞過控制。
3. 在受控 Gmail 網頁手動查看寄出／收件的原始標頭，逐一比對已登記的 messageIdHeader 與實際 Message-ID，另記真實 API message.id。差異保留為驗收結果，不修改 API ID 來配合標頭。
4. 僅保留必要識別及核對結論；不把完整信件、憑證或原始郵件檔提交公開 repo／錯誤紀錄。不使用 messages.get 讀整個信箱，不為此新增 gmail.readonly／modify／compose 等 scope。
5. 驗證重放、逾時／遲到成功、人工結論衝突、額度30、兩社團隔離及④結果不明後只核對、不重寄／重複 append。

目前只有離線測試。Neon 真實交易、跨程序 claim／lease、Gmail 標頭保留、Sheets 正式寫入與完整 E2E 都未驗收；Build／Fake 通過不能宣稱整體寄件已可正式使用。
