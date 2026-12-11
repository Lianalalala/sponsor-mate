// Node 內部離線核心。正式接線仍須經 server-only 邊界，不能當成公開讀寫／寄送 API。
import { createHash } from "node:crypto";
import type { MailReview, ReviewDraft } from "../mail-review/types.ts";
import {
  CONTENT_SCHEMA_VERSION,
  type CheckedContent,
  type ContentEnvelope,
  type ContentVersionErrorCode,
  type ContentVersionResult,
  type DraftVersionEnvelope,
  type ExpectedDraftVersion,
  type ExpectedReviewEvent,
  type ReviewEventEnvelope,
  type SerializedContent,
} from "./types.ts";

type Check = (value: unknown) => boolean;
type Shape<T> = { readonly [K in keyof T]-?: Check };
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === "string";
const identifier = (value: unknown): value is string => string(value) && value.trim() !== "";
const nullableString = (value: unknown) => value === null || string(value);
const list = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);

function matches(value: unknown, shape: Readonly<Record<string, Check>>): boolean {
  return object(value) && Object.keys(value).length === Object.keys(shape).length &&
    Object.entries(shape).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]));
}

// 只核對既有型別的儲存結構，不重做送審、核准、Email、日期或寄前檢核規則。
const DRAFT_SHAPE = {
  id: identifier, clubId: identifier, revision: identifier,
  to: list(string), cc: list(string), bcc: list(string), subject: string, body: string,
  contactId: nullableString,
  vendor: (v) => matches(v, { id: nullableString, name: nullableString }),
  event: (v) => matches(v, {
    id: nullableString, name: nullableString, date: nullableString,
    fields: (fields) => object(fields) && Object.values(fields).every(nullableString),
  }),
  attachments: list((v) => matches(v, { fileRef: nullableString, version: nullableString }) || matches(v, {
    fileRef: nullableString, version: nullableString,
    metadata: (m) => matches(m, { fileName: identifier, contentType: identifier,
      byteLength: (n) => Number.isSafeInteger(n) && (n as number) > 0,
      sha256: (s) => string(s) && /^[a-f0-9]{64}$/.test(s) }),
  })),
  links: list((v) => matches(v, { url: string, resourceVersion: nullableString })),
} satisfies Shape<ReviewDraft>;
const draft = (value: unknown): value is ReviewDraft => matches(value, DRAFT_SHAPE);
const submission: Check = (v) => matches(v, { submittedBy: string, submittedAt: string });
const approval: Check = (v) => matches(v, { reviewerId: string, approvedAt: string, draftRevision: string });
const REVIEW_SHAPES = {
  pending_review: { snapshot: draft, submission, status: (v) => v === "pending_review", approval: (v) => v === null },
  approved: { snapshot: draft, submission, status: (v) => v === "approved", approval },
  invalidated: {
    snapshot: draft, submission, status: (v) => v === "invalidated",
    approval: (v) => v === null || approval(v), invalidationReason: (v) => v === "draft_changed",
  },
} satisfies { [S in MailReview["status"]]: Shape<Extract<MailReview, { status: S }>> };

function review(value: unknown): value is MailReview {
  if (!object(value)) return false;
  switch (value.status) {
    case "pending_review": return matches(value, REVIEW_SHAPES.pending_review);
    case "approved": return matches(value, REVIEW_SHAPES.approved);
    case "invalidated": return matches(value, REVIEW_SHAPES.invalidated);
    default: return false;
  }
}

function envelope(value: unknown): value is ContentEnvelope {
  if (!object(value)) return false;
  const schemaVersion: Check = (v) => v === CONTENT_SCHEMA_VERSION;
  return value.kind === "draft_version"
    ? matches(value, { schemaVersion, kind: (v) => v === "draft_version", draft })
    : matches(value, { schemaVersion, kind: (v) => v === "review_event", eventId: identifier, review });
}

const MESSAGES: Record<ContentVersionErrorCode, string> = {
  invalid_format: "內容封裝格式錯誤，請核對原始資料。",
  unsupported_schema_version: "不支援此內容封裝版本。",
  invalid_expectation: "缺少有效的預期內容索引。",
  checksum_mismatch: "內容與預期校驗值不符。",
  binding_mismatch: "內容與預期社團、草稿、版本或事件不符。",
};
function failure(code: ContentVersionErrorCode): ContentVersionResult<never> {
  return { ok: false, code, message: MESSAGES[code] };
}
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** 專案 v1 格式：物件 key 按 UTF-16 code unit 排序，陣列／字串原樣保留；不是 RFC 8785。 */
function stableJson(value: unknown, ancestors = new Set<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0)) return JSON.stringify(value);
  if (typeof value !== "object" || value === null || ancestors.has(value)) throw new Error("invalid_format");
  ancestors.add(value);
  try {
    const data = (key: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !("value" in descriptor)) throw new Error("invalid_format");
      return stableJson(descriptor.value, ancestors);
    };
    if (Array.isArray(value)) {
      if (Reflect.ownKeys(value).length !== value.length + 1) throw new Error("invalid_format");
      return `[${Array.from({ length: value.length }, (_, i) => data(String(i))).join(",")}]`;
    }
    const prototype = Object.getPrototypeOf(value);
    const keys = Object.keys(value).sort();
    if ((prototype !== Object.prototype && prototype !== null) || Reflect.ownKeys(value).length !== keys.length) {
      throw new Error("invalid_format");
    }
    return `{${keys.map((key) => `${JSON.stringify(key)}:${data(key)}`).join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

function serialize(value: ContentEnvelope): ContentVersionResult<SerializedContent> {
  try {
    const json = stableJson(value);
    if (!envelope(JSON.parse(json))) return failure("invalid_format");
    const bytes = Buffer.from(json, "utf8");
    return { ok: true, value: { bytes, sha256: sha256(bytes) } };
  } catch {
    return failure("invalid_format");
  }
}

export function serializeDraftVersion(value: ReviewDraft): ContentVersionResult<SerializedContent> {
  return serialize({ schemaVersion: CONTENT_SCHEMA_VERSION, kind: "draft_version", draft: value });
}

export function serializeReviewEvent(eventId: string, value: MailReview): ContentVersionResult<SerializedContent> {
  return serialize({ schemaVersion: CONTENT_SCHEMA_VERSION, kind: "review_event", eventId, review: value });
}

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach((item) => freeze(item));
    Object.freeze(value);
  }
  return value;
}

function verify(
  bytes: Uint8Array,
  expected: ExpectedDraftVersion,
  kind: ContentEnvelope["kind"],
  eventId?: string,
): ContentVersionResult<ContentEnvelope> {
  try {
    if (!object(expected) || !identifier(expected.clubId) || !identifier(expected.draftId) ||
      !identifier(expected.draftRevision) || !string(expected.sha256) || !/^[a-f0-9]{64}$/.test(expected.sha256) ||
      (kind === "review_event" && !identifier(eventId))) return failure("invalid_expectation");
    if (!(bytes instanceof Uint8Array)) return failure("invalid_format");
    const copy = Buffer.from(bytes);
    // 先比對可信索引的原始位元組 digest，不從檔案內取得預期 hash。
    if (sha256(copy) !== expected.sha256) return failure("checksum_mismatch");
    const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(copy);
    const value: unknown = JSON.parse(json);
    if (!object(value) || typeof value.schemaVersion !== "number") return failure("invalid_format");
    if (value.schemaVersion !== CONTENT_SCHEMA_VERSION) return failure("unsupported_schema_version");
    // 拒絕重複 key、不同排版／編碼及未支援欄位，不默默轉寫原始檔案。
    if (!envelope(value) || stableJson(value) !== json) return failure("invalid_format");
    const snapshot = value.kind === "draft_version" ? value.draft : value.review.snapshot;
    if (value.kind !== kind || snapshot.clubId !== expected.clubId || snapshot.id !== expected.draftId ||
      snapshot.revision !== expected.draftRevision || (value.kind === "review_event" && value.eventId !== eventId)) {
      return failure("binding_mismatch");
    }
    return { ok: true, value: freeze(value) };
  } catch {
    return failure("invalid_format");
  }
}

/** 只驗證檔案格式、位元組及參照綁定；expected 的來源須由正式後端保證。 */
export function verifyDraftVersion(
  bytes: Uint8Array,
  expected: ExpectedDraftVersion,
): ContentVersionResult<CheckedContent<DraftVersionEnvelope>> {
  const result = verify(bytes, expected, "draft_version");
  if (!result.ok) return result;
  if (result.value.kind !== "draft_version") return failure("binding_mismatch");
  return { ok: true, value: { envelope: result.value, verificationScope: "bytes_and_binding_only" } };
}

/** 核准資訊仍只是歷史資料，須另經既有審核核心、Session／DAL 與寄前檢核。 */
export function verifyReviewEvent(
  bytes: Uint8Array,
  expected: ExpectedReviewEvent,
): ContentVersionResult<CheckedContent<ReviewEventEnvelope>> {
  const result = verify(bytes, expected, "review_event", expected?.eventId);
  if (!result.ok) return result;
  if (result.value.kind !== "review_event") return failure("binding_mismatch");
  return { ok: true, value: { envelope: result.value, verificationScope: "bytes_and_binding_only" } };
}
