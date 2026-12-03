# 完整草稿與審核事件的離線版本格式

本核心只處理 JSON 封裝、穩定序列化、SHA-256 與參照綁定。直接引用
`lib/mail-review/types.ts` 的 `ReviewDraft`、`MailReview`，沒有重寫送審或核准流程。
草稿版本與審核事件各自產生一份檔案資料；事件保存完整的既有審核紀錄及送審快照。
沒有 Drive／Neon adapter、Session、資料庫 migration、Sheets 欄位修改或寄送入口。

## 四個入口

從內部 `version-envelope.ts` 匯入，回傳 `{ ok: true, value }` 或固定訊息的
`{ ok: false, code, message }`；失敗不附帶信件內容、身分或 parser 診斷。

| 函式 | 用途 |
| --- | --- |
| `serializeDraftVersion(draft)` | 封裝既有 `ReviewDraft`，回傳 `bytes` 與 `sha256` |
| `serializeReviewEvent(eventId, review)` | 封裝既有 `MailReview`；不自行提交、核准或改變狀態 |
| `verifyDraftVersion(bytes, expected)` | 校驗後回傳草稿封裝及限定的驗證範圍 |
| `verifyReviewEvent(bytes, expected)` | 校驗後回傳歷史事件封裝及限定的驗證範圍 |

草稿封裝：`{ schemaVersion: 1, kind: "draft_version", draft: ReviewDraft }`。
事件封裝：`{ schemaVersion: 1, kind: "review_event", eventId, review: MailReview }`。
`eventId` 由呼叫端提供，不是核准憑證；此核心不保證唯一性、事件順序或歷史完整性。
儲存結構只核對既有型別的欄位與資料型別，不檢查信件是否完整到可送審、Email 是否有效，
也不重新判定核准時間、角色、目前草稿與核准版本是否相符。這些須重用既有審核及寄前檢核核心。

## schemaVersion 1 的位元組契約

- UTF-8、無 BOM、無縮排、無結尾換行。SHA-256 計算整份封裝的原始位元組，輸出 64 位小寫 hex。
- 每層物件 key 按 JavaScript UTF-16 code unit 的字典序排列，再逐項輸出；數字字串 key 同樣排序，
  例如 `"10"` 在 `"2"` 前。這是本專案 v1 格式，不宣稱符合 RFC 8785。
- 字串使用 JavaScript `JSON.stringify` 的轉義，不去空白、不改大小寫、換行或 Unicode 正規形式。
  陣列保留原順序，`null` 原樣保留，不把缺欄位當作空值。
- 只接受資料物件及密集陣列；拒絕 undefined、BigInt、非有限數、負零、循環、getter、
  symbol／隱藏屬性及 Date 等自訂物件，不呼叫 `toJSON`，避免隱式丟失或改寫資料。
- v1 為封閉格式：缺欄位、額外欄位、錯誤型別、重複 key、不同排版及無效 UTF-8 均拒絕。
  現有業務型別未來新增欄位時，須明確處理格式版本與相容性，不能靜默丟棄。
- 不支援的數字 `schemaVersion` 回報 `unsupported_schema_version`，不自動遷移或降級。

## 可信索引及校驗邊界

`expected` 必須由正式後端從可信索引取得 `sha256`、`clubId`、`draftId`、`draftRevision`；
事件另需 `eventId`。型別名稱不會驗證來源，不能直接把前端或檔案自報的值當成可信索引。
封裝不內含自證用 hash；先以外部預期 digest 核對原始 bytes，再檢查格式與身分綁定。
草稿綁定 `draft` 的社團／ID／revision；事件綁定 `review.snapshot` 及 `eventId`。
事件快照可能是歷史版本，校驗成功不表示它仍是目前版本。

成功的 `verificationScope` 固定為 `bytes_and_binding_only`。回傳的封裝及巢狀資料會凍結，
與輸入物件及 bytes 分離；`bytes` 本身仍可修改，呼叫端必須原樣保存並管理其預期 digest。
SHA-256 不是簽章，不能驗證操作者；若攻擊者同時能換掉檔案和可信索引，本核心無法偵測。
即使事件帶有 `approved`、核准人及核准時間，也只是還原資料，不是已驗證的 Session、
有效人工核准或伺服器最終寄送許可。此核心不產生 `canSend` 或繞過檢核的旗標。

## 後續分工與未保證事項

依 [D-013／D-021](https://app.notion.com/p/3f42685d187981d48ab0c18c2caffeea)，
方向為社團 Drive 保存完整內容、Neon 保存可信控制索引、④保存參照與狀態呈現；
正式儲存設計、欄位及接口尚未定案，此格式不視為資料庫 schema 決策。

- 未來 Drive adapter 應為每個草稿版本及審核事件建立新檔，不要求覆寫既有 JSON。
  本核心只產生資料，不會建立、讀取、覆寫或刪除任何檔案，也不保證 Drive 檔案不可變。
- Neon adapter 須另處理可信索引、唯一 revision／事件 ID、條件式更新、審核失效的持久化及作業恢復。
  這些行為不由此核心保證，正式 schema 與負責分工須先協調。
- 每次修改須建立未使用過的新 revision；還原文字不能重用舊 revision。
  `reconcileReview`、失效保存及保留歷史須由正式流程負責；封裝不會自動建立新版本或恢復核准。
- Session／社團權限、可信最新業務資料及附件版本、寄送前版本競爭、額度保留、寄送重入、
  跨程序交易與結果不明處理仍缺正式接口。Neon 交易也無法原子回滾 Google 操作。
- 檔案遺失、Drive 成功但 Neon 寫入失敗、④同步失敗，以及直接改 Sheets 的競爭問題，
  仍須正式 adapter 與作業契約處理；本核心不恢復、不重試，也不保證歷史保留。
- 正式 Next.js 接線須建立 `server-only` 邊界，僅供後端使用；目前是 Node 內部離線入口，未被 app 匯入。
  不應將完整內容寫入錯誤、日誌或公開回應。

## 離線驗證（Windows PowerShell）

```powershell
node --test "lib/mail-storage/__tests__/version-envelope.test.ts"
npm.cmd test
npx.cmd --no-install tsc --noEmit
npx.cmd --no-install eslint lib/mail-storage/types.ts lib/mail-storage/version-envelope.ts lib/mail-storage/__tests__/version-envelope.test.ts
```

測試涵蓋完整欄位及審核狀態還原、固定位元組、key 順序穩定性、字串／陣列保留、
竄改及重算 hash、跨社團／草稿／revision／事件、不同檔案類型、格式版本不支援、
壞檔、缺漏／額外欄位及錯誤內容隱匿。全部使用虛構資料及固定時間，不讀環境變數，
不呼叫 Drive、Neon、Gmail 或 AI；不宣稱是正式儲存或寄送 E2E 驗收。
