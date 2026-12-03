import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  approveReview, reconcileReview, submitForReview,
  type MailReview, type ReviewDraft, type ReviewResult,
} from "../../mail-review/index.ts";
import type {
  ContentVersionErrorCode, ContentVersionResult, ExpectedDraftVersion, SerializedContent,
} from "../types.ts";
import {
  serializeDraftVersion, serializeReviewEvent, verifyDraftVersion, verifyReviewEvent,
} from "../version-envelope.ts";

type Mutable<T> = T extends readonly (infer U)[] ? Mutable<U>[] :
  T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;

// 全為虛構內容；不載入 Session、環境變數、Google 或 Neon。
function fixture(): Mutable<ReviewDraft> {
  return {
    id: "draft-test", clubId: "club-test", revision: "r1",
    to: ["one@example.invalid", "two@example.invalid"], cc: ["cc@example.invalid"], bcc: ["bcc@example.invalid"],
    subject: " 虛構活動合作邀約 ", body: "虛構窗口您好：\r\n合作內容 🙂 e\u0301。\n",
    contactId: "contact-test", vendor: { id: "vendor-test", name: "虛構廠商" },
    event: { id: "event-test", name: "虛構活動", date: "2026-12-20", fields: { venue: "虛構會館", needs: null } },
    attachments: [{ fileRef: "proposal-test", version: "v1" }, { fileRef: "appendix-test", version: null }],
    links: [{ url: "https://files.example.invalid/proposal", resourceVersion: "link-v1" },
      { url: "https://example.invalid/info", resourceVersion: null }],
  };
}

function success<T>(result: ContentVersionResult<T>): T {
  assert.ok(result.ok, result.ok ? undefined : result.message);
  return result.value;
}
function reviewSuccess<T extends MailReview>(result: ReviewResult<T>): T {
  assert.ok(result.ok, result.ok ? undefined : result.message);
  return result.review;
}
function failure(result: ContentVersionResult<unknown>, code: ContentVersionErrorCode) {
  assert.ok(!result.ok);
  assert.equal(result.code, code);
  assert.equal("value" in result, false, "失敗時不回傳部分信件或核准資料");
}
function expected(file: SerializedContent, draft: ReviewDraft = fixture()): ExpectedDraftVersion {
  return { clubId: draft.clubId, draftId: draft.id, draftRevision: draft.revision, sha256: file.sha256 };
}
function reviews(draft: ReviewDraft = fixture()) {
  const pending = reviewSuccess(submitForReview(draft, {
    id: "submitter-test", clubId: draft.clubId, canSubmitForReview: true, canApprove: false,
  }, "2026-12-01T09:00:00+08:00"));
  const approved = reviewSuccess(approveReview(pending, draft, {
    id: "reviewer-test", clubId: draft.clubId, canSubmitForReview: true, canApprove: true,
  }, "2026-12-01T09:01:00+08:00"));
  const invalidated = reviewSuccess(reconcileReview(approved, { ...draft, revision: "r2", body: "修改後的虛構文字" }));
  const pendingInvalidated = reviewSuccess(reconcileReview(pending, { ...draft, revision: "r2" }));
  return { pending, approved, invalidated, pendingInvalidated };
}
/** 模擬索引確實對應這份壞檔，測試格式驗證；不是正式可信索引 adapter。 */
function raw(bytes: Uint8Array | string): SerializedContent {
  const copy = typeof bytes === "string" ? Buffer.from(bytes, "utf8") : Buffer.from(bytes);
  return { bytes: copy, sha256: createHash("sha256").update(copy).digest("hex") };
}

describe("內容版本封裝：離線格式、位元組與綁定", () => {
  it("完整還原既有 ReviewDraft 的所有欄位，不去空白、不改換行、Unicode、null 或清單順序", () => {
    const draft = fixture();
    const file = success(serializeDraftVersion(draft));
    const checked = success(verifyDraftVersion(file.bytes, expected(file, draft)));
    assert.deepEqual(checked.envelope, { schemaVersion: 1, kind: "draft_version", draft });
    assert.equal(checked.verificationScope, "bytes_and_binding_only");
    assert.notEqual(checked.envelope.draft, draft);
    assert.equal(Buffer.from(file.bytes).toString("utf8").endsWith("\n"), false);
  });

  it("允許尚未符合送審條件的草稿作為資料，不冒充既有送審規則", () => {
    const draft = { ...fixture(), subject: "", body: "", to: [], cc: [], bcc: [], contactId: null,
      vendor: { id: null, name: null }, event: { id: null, name: null, date: null, fields: {} },
      attachments: [{ fileRef: null, version: null }], links: [] };
    const file = success(serializeDraftVersion(draft));
    assert.deepEqual(success(verifyDraftVersion(file.bytes, expected(file, draft))).envelope.draft, draft);
  });

  for (const name of ["pending", "approved", "invalidated", "pendingInvalidated"] as const) {
    it(`審核事件完整保留既有 ${name} 紀錄、快照、身分、時間及失效原因`, () => {
      const review = reviews()[name];
      const file = success(serializeReviewEvent("event-test", review));
      const checked = success(verifyReviewEvent(file.bytes, { ...expected(file), eventId: "event-test" }));
      assert.deepEqual(checked.envelope, { schemaVersion: 1, kind: "review_event", eventId: "event-test", review });
      assert.equal(checked.verificationScope, "bytes_and_binding_only");
    });
  }

  it("固定 v1 JSON 位元組：key 依 UTF-16 排序（包括數字字串），UTF-8 無 BOM／排版換行", () => {
    const draft: ReviewDraft = {
      id: "d", clubId: "c", revision: "r", subject: " A ", body: "甲\r\n🙂e\u0301", to: [], cc: [], bcc: [],
      contactId: null, vendor: { id: null, name: null },
      event: { id: null, name: null, date: null, fields: { "2": "二", "10": "十", "é": "e", a: null } },
      attachments: [], links: [],
    };
    const golden = '{"draft":{"attachments":[],"bcc":[],"body":"甲\\r\\n🙂e\u0301","cc":[],"clubId":"c","contactId":null,"event":{"date":null,"fields":{"10":"十","2":"二","a":null,"é":"e"},"id":null,"name":null},"id":"d","links":[],"revision":"r","subject":" A ","to":[],"vendor":{"id":null,"name":null}},"kind":"draft_version","schemaVersion":1}';
    const file = success(serializeDraftVersion(draft));
    assert.deepEqual(file.bytes, Buffer.from(golden, "utf8"));
    assert.equal(file.sha256, createHash("sha256").update(Buffer.from(golden, "utf8")).digest("hex"));
    assert.match(file.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(success(verifyDraftVersion(file.bytes, expected(file, draft))).envelope.draft, draft);
  });

  it("所有物件的 key 順序改變，草稿與審核事件的位元組及 digest 都不變", () => {
    function reverseKeys(value: unknown): unknown {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)]));
      }
      return value;
    }
    const draft = fixture();
    assert.deepEqual(success(serializeDraftVersion(draft)), success(serializeDraftVersion(reverseKeys(draft) as ReviewDraft)));
    const review = reviews().approved;
    assert.deepEqual(success(serializeReviewEvent("e1", review)),
      success(serializeReviewEvent("e1", reverseKeys(review) as MailReview)));
  });

  it("字串不做 Unicode 正規化，陣列不重新排序", () => {
    const original = fixture();
    const baseline = success(serializeDraftVersion(original));
    for (const draft of [{ ...original, body: original.body.normalize("NFC") },
      { ...original, to: [...original.to].reverse() }, { ...original, attachments: [...original.attachments].reverse() }]) {
      assert.notEqual(success(serializeDraftVersion(draft)).sha256, baseline.sha256);
    }
  });

  const changes: readonly [string, (draft: Mutable<ReviewDraft>) => void][] = [
    ["主旨", (d) => { d.subject += "修改"; }], ["內文", (d) => { d.body += "修改"; }],
    ["To", (d) => { d.to[0] = "changed@example.invalid"; }], ["Cc", (d) => { d.cc = []; }],
    ["Bcc", (d) => { d.bcc = []; }], ["窗口", (d) => { d.contactId = null; }],
    ["廠商", (d) => { d.vendor.name = "另一虛構廠商"; }], ["活動欄位", (d) => { d.event.fields.venue = "另一會館"; }],
    ["附件參照", (d) => { d.attachments[0].fileRef = "changed-file"; }],
    ["附件版本", (d) => { d.attachments[0].version = "v2"; }],
    ["連結版本", (d) => { d.links[0].resourceVersion = "link-v2"; }],
  ];
  for (const [label, change] of changes) {
    it(`竄改${label}並重算檔案 hash，仍不能符合原可信索引的預期 digest`, () => {
      const original = success(serializeDraftVersion(fixture()));
      const changed = fixture();
      change(changed);
      const tampered = success(serializeDraftVersion(changed));
      failure(verifyDraftVersion(tampered.bytes, expected(original)), "checksum_mismatch");
    });
  }

  it("改核准人、時間或核准版本，重算的新 digest 不能取代原可信索引", () => {
    const review = reviews().approved;
    const original = success(serializeReviewEvent("e1", review));
    assert.ok(review.status === "approved");
    for (const approval of [{ ...review.approval, reviewerId: "other-person" },
      { ...review.approval, approvedAt: "2026-12-01T09:02:00+08:00" },
      { ...review.approval, draftRevision: "r2" }]) {
      const changed = success(serializeReviewEvent("e1", { ...review, approval }));
      failure(verifyReviewEvent(changed.bytes, { ...expected(original), eventId: "e1" }), "checksum_mismatch");
    }
  });

  for (const [label, mismatch] of [
    ["跨社團", { clubId: "other-club" }], ["跨草稿", { draftId: "other-draft" }],
    ["版本不符", { draftRevision: "r2" }],
  ] as const) {
    it(`${label}：即使 digest 正確，草稿及審核事件仍不能互套`, () => {
      const file = success(serializeDraftVersion(fixture()));
      failure(verifyDraftVersion(file.bytes, { ...expected(file), ...mismatch }), "binding_mismatch");
      const event = success(serializeReviewEvent("e1", reviews().approved));
      failure(verifyReviewEvent(event.bytes, { ...expected(event), eventId: "e1", ...mismatch }), "binding_mismatch");
    });
  }

  it("不同審核事件及兩種檔案不能互相替代", () => {
    const draft = success(serializeDraftVersion(fixture()));
    const event = success(serializeReviewEvent("e1", reviews().approved));
    failure(verifyReviewEvent(event.bytes, { ...expected(event), eventId: "e2" }), "binding_mismatch");
    failure(verifyDraftVersion(event.bytes, expected(event)), "binding_mismatch");
    failure(verifyReviewEvent(draft.bytes, { ...expected(draft), eventId: "e1" }), "binding_mismatch");
  });

  it("schemaVersion 不支援時停止，不嘗試轉換或降級", () => {
    const file = success(serializeDraftVersion(fixture()));
    for (const version of [0, 2, 999]) {
      const changed = raw(Buffer.from(file.bytes).toString("utf8").replace('"schemaVersion":1', `"schemaVersion":${version}`));
      failure(verifyDraftVersion(changed.bytes, expected(changed)), "unsupported_schema_version");
    }
  });

  it("沒有有效的索引預期值，不能只算檔案 hash 就聲稱驗證成功", () => {
    const file = success(serializeDraftVersion(fixture()));
    for (const invalid of [null, {}, { ...expected(file), sha256: undefined },
      { ...expected(file), sha256: "" }, { ...expected(file), sha256: "a".repeat(63) },
      { ...expected(file), sha256: "G".repeat(64) }, { ...expected(file), clubId: " " }]) {
      failure(verifyDraftVersion(file.bytes, invalid as ExpectedDraftVersion), "invalid_expectation");
    }
    const event = success(serializeReviewEvent("e1", reviews().approved));
    failure(verifyReviewEvent(event.bytes, { ...expected(event), eventId: "" }), "invalid_expectation");
  });

  it("檔案自帶 hash 不成為預期值，也不屬於 v1 封裝欄位", () => {
    const original = success(serializeDraftVersion(fixture()));
    const parsed = JSON.parse(Buffer.from(original.bytes).toString("utf8"));
    parsed.sha256 = original.sha256;
    parsed.draft.body = "竄改的虛構內容";
    const file = raw(JSON.stringify(parsed));
    failure(verifyDraftVersion(file.bytes, expected(original)), "checksum_mismatch");
    failure(verifyDraftVersion(file.bytes, expected(file)), "invalid_format");
  });

  it("壞 JSON、截斷、無效 UTF-8、BOM、重複 key 及不同排版，即使 digest 相符仍拒絕", () => {
    const source = Buffer.from(success(serializeDraftVersion(fixture())).bytes).toString("utf8");
    for (const invalid of ["{", source.slice(0, -1), Buffer.from([0xff]), `\uFEFF${source}`, `${source}\n`,
      source.replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1'),
      JSON.stringify(JSON.parse(source), null, 2)]) {
      const file = raw(invalid);
      failure(verifyDraftVersion(file.bytes, expected(file)), "invalid_format");
    }
  });

  it("缺少欄位、錯誤型別與額外欄位不會被靜默丟棄或補值", () => {
    const original = success(serializeDraftVersion(fixture()));
    for (const change of [(d: Record<string, unknown>) => { delete d.body; },
      (d: Record<string, unknown>) => { d.to = "one@example.invalid"; },
      (d: Record<string, unknown>) => { d.approved = true; }]) {
      const parsed = JSON.parse(Buffer.from(original.bytes).toString("utf8"));
      change(parsed.draft);
      const file = raw(JSON.stringify(parsed));
      failure(verifyDraftVersion(file.bytes, expected(file)), "invalid_format");
    }
  });

  it("拒絕會被 JSON 隱式丟失／改寫的輸入，不執行 getter 或 toJSON", () => {
    const sparse = fixture();
    delete sparse.to[0];
    const cyclic = fixture();
    Object.assign(cyclic.event.fields, { cycle: cyclic });
    let called = false;
    const getter = fixture();
    Object.defineProperty(getter, "body", { enumerable: true, get() { called = true; return "不可執行"; } });
    const customJson = Object.assign(fixture(), { toJSON() { called = true; return fixture(); } });
    for (const bad of [null, { ...fixture(), body: undefined }, { ...fixture(), body: NaN },
      { ...fixture(), body: BigInt(1) }, { ...fixture(), body: new Date(0) }, sparse, cyclic, getter, customJson]) {
      failure(serializeDraftVersion(bad as ReviewDraft), "invalid_format");
    }
    assert.equal(called, false);
  });

  it("輸入後續修改不改變已產生的檔案；讀回快照遞迴凍結，輸入 bytes 改變也不污染它", () => {
    const draft = fixture();
    const file = success(serializeDraftVersion(draft));
    const checked = success(verifyDraftVersion(file.bytes, expected(file)));
    draft.body = "修改後的虛構內容";
    assert.deepEqual(checked.envelope.draft, fixture());
    for (const item of [checked.envelope, checked.envelope.draft, checked.envelope.draft.event.fields,
      checked.envelope.draft.attachments, checked.envelope.draft.attachments[0]]) assert.ok(Object.isFrozen(item));
    assert.throws(() => { (checked.envelope.draft as Mutable<ReviewDraft>).body = "不能改"; }, TypeError);
    file.bytes[0] = 0;
    assert.deepEqual(checked.envelope.draft, fixture());
    failure(verifyDraftVersion(file.bytes, expected(file)), "checksum_mismatch");
  });

  it("核准事件只還原歷史資料，不認證身分、不追蹤目前版本，也不產生寄送許可", () => {
    const original = reviews().approved;
    const file = success(serializeReviewEvent("e1", original));
    const checked = success(verifyReviewEvent(file.bytes, { ...expected(file), eventId: "e1" }));
    assert.deepEqual(checked.envelope.review, original);
    assert.equal(checked.verificationScope, "bytes_and_binding_only");
    assert.equal("canSend" in checked, false);
    assert.equal("actor" in checked, false);
    const current = { ...fixture(), revision: "r3" }; // 文字還原仍是新版本。
    assert.equal(reviewSuccess(reconcileReview(checked.envelope.review, current)).status, "invalidated");
    assert.equal(checked.envelope.review.status, "approved", "封裝不自行持久化失效或改寫歷史事件");
    const invalidated = reviews().invalidated;
    const history = success(serializeReviewEvent("e2", invalidated));
    const restored = success(verifyReviewEvent(history.bytes, { ...expected(history), eventId: "e2" }));
    assert.equal(reviewSuccess(reconcileReview(restored.envelope.review, fixture())).status, "invalidated");
  });

  it("錯誤不附帶原始 JSON、身分、Email、信件內容或 JSON parser 診斷", () => {
    const privateText = "虛構但不可出現在錯誤的完整內文";
    const file = raw(`{"${privateText}":`);
    const result = verifyDraftVersion(file.bytes, expected(file));
    failure(result, "invalid_format");
    assert.equal(JSON.stringify(result).includes(privateText), false);
    assert.equal(JSON.stringify(result).includes("example.invalid"), false);
    assert.equal("cause" in result, false);
  });
});
