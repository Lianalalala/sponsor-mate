import type { MailReview, ReviewDraft } from "../mail-review/types.ts";

/** 只定義離線檔案格式；不是 Drive／Neon schema。 */
export const CONTENT_SCHEMA_VERSION = 1 as const;

export interface DraftVersionEnvelope {
  readonly schemaVersion: typeof CONTENT_SCHEMA_VERSION;
  readonly kind: "draft_version";
  readonly draft: ReviewDraft;
}

/** eventId 由呼叫端提供；本核心不產生 ID，也不保證唯一或事件順序。 */
export interface ReviewEventEnvelope {
  readonly schemaVersion: typeof CONTENT_SCHEMA_VERSION;
  readonly kind: "review_event";
  readonly eventId: string;
  readonly review: MailReview;
}

export type ContentEnvelope = DraftVersionEnvelope | ReviewEventEnvelope;

export interface SerializedContent {
  /** UTF-8、無 BOM、無結尾換行；必須原樣儲存，sha256 對應這些位元組。 */
  readonly bytes: Uint8Array;
  /** 64 位小寫 hex；須由正式 adapter 保存到可信索引，不放在檔案內自證。 */
  readonly sha256: string;
}

/** 必須取自可信後端索引；型別本身不能證明來源可信或呼叫者有權限。 */
export interface ExpectedDraftVersion {
  readonly clubId: string;
  readonly draftId: string;
  readonly draftRevision: string;
  readonly sha256: string;
}

export interface ExpectedReviewEvent extends ExpectedDraftVersion {
  readonly eventId: string;
}

export interface CheckedContent<T extends ContentEnvelope> {
  readonly envelope: T;
  /** 不代表 Session 已驗證、核准有效、目前版本未變或已有寄送許可。 */
  readonly verificationScope: "bytes_and_binding_only";
}

export type ContentVersionErrorCode =
  | "invalid_format"
  | "unsupported_schema_version"
  | "invalid_expectation"
  | "checksum_mismatch"
  | "binding_mismatch";

export type ContentVersionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: ContentVersionErrorCode; readonly message: string };
