# E01／E02 外寄守門核心

依 [Decision Log](https://app.notion.com/p/3f42685d187981d48ab0c18c2caffeea)、
[系統架構](https://app.notion.com/p/3f42685d1879816e8378dd53a127cb8b) 與
[E01／E02 驗收清單](https://app.notion.com/p/4092685d187981d499cad5745dda1646)，
集中核對「有效逐封人工核准」及「廠商停止聯絡」兩項必要條件。

`evaluateSendGuards(input)` 是供可信伺服器接線與 Node 離線測試使用的純函式，
不讀環境變數、不驗證 Session、不查資料庫、不發 HTTP、不寄送或保存資料。
目前沒有正式 adapter、公開 API、Server Action 或 server-only 匯出入口。
正式接線必須經伺服器專用邊界，不能把前端執行此函式當成授權控制。

## 輸入契約

| 輸入 | 必須由後端提供的資料 |
| --- | --- |
| `actor` | 驗證 Session 及目前成員資格後的 id、clubId、明確的 `canSend` 能力；未登入用 null |
| `draft` | 目前版本的完整 `ReviewDraft`，包含社團、收件人、主旨、正文、附件與版本 |
| `review` | 可信儲存層載入的該封信審核紀錄；未送審用 null，不能採用 request body 自製的已核准物件 |
| `vendor` | 同社團①廠商主檔的 vendorId、clubId、資料 revision 及 `Confirmed<boolean>` 停止聯絡資料 |

`canSend` 是正式權限系統驗證後的能力，不從 `canApprove` 或角色名稱推測。
本核心不決定哪種角色可以寄送；也不新增核准有效天數、自審禁止或停止聯絡的例外。
額外的 `approved`、頂層 `canSend`、`preSendResult` 等旗標不參與判斷。

**型別、confirmed 或能力值不是來源認證。** 結構完全合法的偽造資料，純函式無法辨識其來源。
正式入口必須自行驗證身分、依登入者社團查詢資料，不能直接把請求 body 當成此函式的輸入。
活動及附件的歸屬也須由 loader 檢查，不能只依草稿上自報的社團。

## 檢查順序

1. 身分、寄送能力、草稿識別及社團歸屬不完整或不符時，立即阻擋。
2. 廠商資料若屬於其他社團或其他廠商，不採用該筆停止聯絡旗標。
3. E01 重用 `mail-review.reconcileReview`，核對完整快照、草稿版本與審核紀錄。
   只有仍為 `approved` 才通過；待審核、失效、缺漏或不合法紀錄都阻擋。
   不重寫既有快照比較、時間檢查及修改失效規則。
4. E02 只接受已確認且為 boolean 的主檔資料：true 阻擋；false 才符合此項條件。
   未確認、缺版本、null、字串「否」、讀不到廠商等都不能當 false。
   這項限制不依活動或外寄類型分支，適用首次邀約、催信及其他外寄。
   ③「停止追蹤／已拒絕」及⑤暫存不是①的停止聯絡旗標，不在此另訂 E03 例外。

回傳失敗原因只含固定代碼，不包含完整信件、收件人、核准快照或原始例外。
可能同時回報 E01 與 E02；身分或歸屬不符則先阻擋，不回傳其他社團資料。
結果及其 finding／binding 均凍結，不修改輸入，也不保存失效審核紀錄。

## 回傳範圍

- `status: "blocked"`：`findings` 的 code 為 `access／data／E01／E02`，附固定 reason。
- `status: "guards_passed"`：僅 E01／E02 對目前輸入通過，附
  `clubId／draftId／draftRevision／vendorId／vendorRevision` 綁定。
- 兩者皆標記 `scope: "E01_E02_only"`，**不是最終 canSend 或可重放的寄送許可**。

既有 `checkPreSend` 仍須針對最新收件人、廠商、活動、附件及連結證據執行；
這兩項守門通過不表示新的窗口、企劃書或其他資料已通過完整檢核。
催信候選 `recommended`、寄前 `pass` 與 Sheets 的「已核准」文字都不能代替可信的逐封核准。
收到的人工補登回覆不執行外寄，本核心不處理補登流程。

## 最新資料與失效生命週期

- 每次準備寄送都須重新取得目前草稿、可信審核紀錄及①停止聯絡資料，不沿用前端快取的通過結果。
  loader 讀取失敗時，正式入口應拒絕請求；不能回退到預設 false 或舊的通過結果。
- 每次編輯須換成未用過的新 revision，並由 DAL 保存 `reconcileReview` 的失效結果與歷史。
  此守門函式只核對當下輸入，不能察覺呼叫端漏存的中間修改。
  保存為 invalidated 的紀錄即使還原舊內容也不恢復核准；舊 approval 只供追溯。
- 版本綁定便於後續核對，但無法證明資料來源最新，也無法鎖住檢查後的修改。
  停止聯絡由否改為是後，必須用新的主檔資料再檢查，不能沿用原先 guards_passed。
- 正式流程仍須處理版本競爭、完整最終寄件內容、每日額度原子保留、寄送重入、
  未決寄件與結果保存；不能宣稱此純函式已完成伺服器端最終寄送許可。

## 離線測試與後續驗收

`__tests__/guards.test.ts` 使用既有送審／核准函式建立虛構紀錄，
涵蓋缺少核准、修改後失效、還原文字、停止聯絡更新、外寄類型、資料未知、
角色能力、跨社團／跨廠商、前端自報旗標及與 pre-send 的組合邊界。
不呼叫 AI、Google、Neon，也不讀取 .env.local。

```powershell
node --test lib/mail-send/__tests__/guards.test.ts
npm.cmd test
npx.cmd --no-install tsc --noEmit --incremental false
npx.cmd --no-install eslint lib/mail-send/guards.ts lib/mail-send/__tests__/guards.test.ts
```

正式寄送入口接上後，還須驗收：後端實際載入最新可信資料、沒有繞過檢查的寄送路徑、
E01／E02 阻擋時模擬寄件器零呼叫，以及檢查到寄送之間資料更新的競爭處理。
單元測試通過不代表 E01／E02 的伺服器整合或 E2E 已驗收。

## 首次邀約的離線流程整合

`__tests__/helpers/offline-flow.ts` 是測試專用流程驅動器，
`__tests__/offline-flow.test.ts` 用虛構資料將現有核心串成一條首次邀約案例：

1. `drafts.generateDraft` 生成純文字，再以模擬可信資料組成完整 `ReviewDraft`。
2. 分別呼叫 `mail-review.submitForReview`、`approveReview`；人工核准是獨立的模擬操作，
   不能因準備模擬寄送而自動核准。修改後重用 `reconcileReview`，將失效結果存回模擬儲存。
3. 準備模擬寄送時，重新載入模擬操作者、目前草稿、審核、廠商、基準、證據及可信 Attempt 額度快照。
   操作只採請求的 `draftId`，不把前端附帶的 actor、核准紀錄、權限或通過旗標當來源。
4. 呼叫共用 `checkMailSendPreflight`，由它組合 `evaluateSendGuards`、`checkPreSend` 與
   `evaluateAttemptQuota`；只有 `prechecked` 才繼續保留模擬作業。
5. 只將本次重新核對、凍結的核准快照交給 spy 模擬寄送器，再記錄明確標示為模擬的結果。

### 模擬結果與重複請求

- 模擬寄送器只在測試中定義，不發 HTTP；結果只有 `simulated_success`、
  `simulated_failure`、`unknown`。拋錯或回傳未知格式時，保留 unknown，不重試。
- 結果只保存在測試記憶體，標示 `scope: offline_simulation_only`，不寫入④、
  不產生 Gmail Message ID，也不加入規則引擎的正式成功歷史。模擬成功不等於 Gmail 成功。
- 測試 Map 先依社團、草稿及版本保留作業；已有作業便不再呼叫模擬寄送器。
  結果記錄失敗時保留 pending，回傳 `recorded: false`，不能當成結果已保存。
- 重新建立驅動器但仍共用同一個 Map 的案例，只驗證不忽略既有模擬作業。
  **這不驗收跨程序、資料庫持久化或當機恢復，也不定義正式失敗重送政策。**
- 結果紀錄只含作業識別、版本綁定、固定 outcome 與時間，不含完整信件、收件人或原始例外。

### 驗證邊界

沒有新增正式寄送器、公開 API、Server Action、Client Component、正式匯出或環境變數放行開關；
`app/` 與正式 adapter 不得匯入這個測試驅動器。現有核心沒有被重寫，
這組零呼叫測試證明的是此離線組合，不代表尚未接線的正式 API 已安全拒絕寄送。

模擬 `getActor`／loader 只能驗證資料流沒有採用前端自報欄位，不能認證真實 Session、
角色、社團或資料來源。正式 DAL 還須取得最新可信資料、保存審核失效與歷史，
並處理資料檢查後至寄送之間的版本競爭、額度原子保留、重入及持久化結果核對。
Gmail 真實成功證據、Sheets 寫回、附件實際內容／權限、E03 例外及④狀態轉換仍待正式整合。

這組測試涵蓋未核准、修改後失效、停止聯絡、必填資料／附件／連結證據不合格、
合格封包恰好一次模擬、未知結果不重試、前端自報資料、資料讀取失敗、每日額度與結果記錄失敗。

```powershell
node --test lib/mail-send/__tests__/offline-flow.test.ts
npm.cmd test
npx.cmd --no-install tsc --noEmit --incremental false
npx.cmd --no-install eslint lib/mail-send/__tests__/helpers/offline-flow.ts lib/mail-send/__tests__/offline-flow.test.ts
```

全程使用虛構身分與固定時間，不讀取環境檔、不呼叫 AI、Google、Gmail 或 Neon。

## 共用寄送 Preflight（Neon 原子交易前）

`preflight.ts` 的 `checkMailSendPreflight` 是正式伺服器服務與離線整合共用的純檢查入口。
它只組合既有函式，不新增寄信、角色、核准或每日額度規則，也不讀資料、保存資料或發 HTTP。
`app/`、Server Action 或將來的 adapter 須透過伺服器專用的驗證／DAL 邊界呼叫，
不得匯入 `__tests__/helpers/offline-flow.ts`，也不能把前端執行此純函式當成授權。

輸入沿用 `SendGuardInput`，另加：

| 欄位 | 來源契約 |
| --- | --- |
| `source` | 後端完成 Session、目前成員／寄送能力及同社團資料載入後才提供 `trusted_server`；其他值一律拒絕 |
| `preSend` | 同社團的最新基準、policy 與連結證據；草稿固定使用頂層目前 `draft`，忽略額外夾帶的 draft |
| `history` | 明確的 `clubId`、`completeness: complete` 與完整社團 `records`；缺失、未知或混入他社團紀錄皆拒絕 |
| `now` | 可信伺服器時間；沿用規則引擎的 Asia/Taipei 日期計算 |

`source`／`completeness` 只是呼叫契約，純函式無法認證來源、完整性、即時性或社團資源歸屬。
正式 loader 必須實際驗證操作者、活動／附件歸屬及完整歷史，不能從 request body 填入這些聲明。
依 D-034，`canSend` 由正式權限服務依目前設定產生，不能從角色名、核准能力或 Agent 文字推論；
本輪不新增開放組員寄信的開關或修改權限規則。

檢查順序為來源 → E01／E02 守門 → `checkPreSend` → 同社團歷史與每日額度初檢。
`blocked` 只回固定 `reason`，不回 finding 的自由文字、完整信件、Email 或原始例外。
成功只回 `status: prechecked`、`scope: before_atomic_reservation` 與凍結的
`actorId／clubId／draftId／draftRevision／vendorId／vendorRevision／eventId／referenceRevision` 綁定。
不回 `canSend: true`、審核快照、Gmail 憑證或可重放的正式寄送許可。

Preflight 不保存審核失效。編輯／載入流程仍須以 `reconcileReview` 保存 invalidated 與歷史；
offline-flow 已保留這個步驟，保存失敗便停止，之後才呼叫共用入口。
測試 fixture 抽到 `__tests__/helpers/mail-fixture.ts`，共用 Preflight 測試與原離線流程使用同一份虛構資料。

### D-033 後續接線邊界

1. 正式服務每次從可信 Session／DAL 載入資料、保存必要的失效結果，再呼叫此 Preflight。
2. `prechecked` 只允許繼續進入 Liana 的 Neon 寄送作業交易；不能據此直接呼叫 Gmail。
   交易須重新核對目前版本／指紋、逐封核准、E01／E02、最新來源 revision 與操作權限，
   鎖社團計算額度（包括 sending／unknown）、原子占額度、登記 `mail_send_attempt` 並防止重複寄送。
   初檢與交易之間可能有修改、撤權或其他寄送，初檢不提供競爭控制或額度保留。
3. Gmail adapter 只能消費交易取得的該次作業與核准封包。結果不明保持 unknown，不自動重試；
   結果持久化與人工核對仍須實作及驗收。現有每日額度初檢對未決紀錄保守暫停，不能取代交易規則。

D-032 仍暫定；本輪不實作 Drive／④封存、Neon schema、正式寄送 API 或 Gmail adapter。
目前只有共用純檢查及離線整合；沒有真 Session／Neon／Google E2E 或正式寄信安全驗收。

## D-033 寄送作業接口草案

`attempts.ts` 定義 reserve、單次 dispatch 領取、結果回報、人工核對及超時恢復的伺服器內部接口；
`attempt-checks.ts` 重用核准／E01／E02、寄前檢核、既有 SHA-256 封裝及每日上限，提供鎖內資料的純檢查。
沒有新增 Neon 或 Gmail 實作；Fake Adapter 僅位於 `__tests__/helpers/`，正式程式不得匯入。
完整信任邊界、狀態表、交易保證及 Liana 待確認事項見 [attempt-contract.md](./attempt-contract.md)。
HTTP 4xx 不單獨構成 failed 證據；拒絕證據須由可信後端獨立查驗並綁定作業／execution／version，否則維持 unknown。
未決只阻擋同草稿，unknown占額度；人工未寄出映射為 failed＋confirmed_not_sent 已獲 Liana 確認；
人工未寄出後只能以新的明確請求重新檢查；Fake 不代表正式 Store／CAS 已完成，也不構成自動重送授權。

## Gmail Adapter 與④回寫（PR #24 之後的獨立分支）

最新已確認 D-033 規則、Worker kickoff／after() 接線、D-032 附件 manifest 與 Message-ID 真實驗收條件見 [WORKER-HANDOFF.md](./WORKER-HANDOFF.md)。

上節「沒有 Gmail 實作」描述 PR #24 契約範圍；本分支另新增 `delivery.ts` 的 server-only 入口。
`gmail-adapter.ts` 實作單次 Dispatch → MIME／附件驗證 → 一次 Gmail HTTP → 保存結果；
④由獨立的 `sheets/mail-writeback.ts` 處理，使用持久化工作抽象接口，與寄信補償分離。
正式 Neon Store／outbox 原子性、OAuth 接線與真實 E2E 尚未完成；離線 Fake 不構成跨程序冪等保證。
完整接線、25 欄映射、重讀核對及限制見 [DELIVERY.md](./DELIVERY.md)。

### Liana 雙交易與 DI 更新

PR #20／#24／#25 已在 main。正式接線用 `getClubDeliveryDependencies()` 重用現有 Token Provider 與 Sheet binding DAL；
Adapter 注入 `getAccessToken`，④ Worker 另注入 `getSpreadsheetId`，不在 Adapter 讀取 Session／環境變數／Neon。
新增 `beginGmailHttp` 的持久化開始標記、live invalid_grant 寄前失敗證據、保留原 execution 的 unknown→sent 條件核對，
及 `SentMailSnapshot.dispatch` 的結果版本綁定。交易 B 必須將 sent＋唯一 outbox 同交易提交；人工結論後的遲到成功只記衝突。
本輪實作的是 Adapter／檢查／契約及 Fake 測試，不是正式 SQL、跨程序持久化或真實 E2E；產品仍沒有公開寄信入口。
