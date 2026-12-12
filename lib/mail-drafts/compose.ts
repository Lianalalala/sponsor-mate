// 客製邀約信草稿（12/11）：組成 ReviewDraft（蘇的寄信流程與寄前檢核用同一份格式）、檢查人工修改。
// 純函式，不連資料庫、不呼叫 AI。

import type { AttachmentMetadata, ReviewDraft } from "../mail-review/types.ts";
import { serializeDraftVersion, verifyDraftVersion } from "../mail-storage/version-envelope.ts";

export const SUBJECT_MAX = 150;
export const BODY_MAX = 8000;

export interface DraftSource {
  draftId: string;
  clubId: string;
  revision: number;
  vendor: { id: string; name: string; email: string | null };
  event: { id: string; name: string; date: string };
  /**
   * 企劃書：Drive 檔案 ID 與版本（v1、v2…），當附件寄出。
   * metadata（檔名、類型、大小、SHA-256）是蘇的 MIME 組裝要求的附件資訊，寄信時會重新下載比對；
   * 沒有 metadata 的附件寄不出去
   */
  proposal: { fileId: string; version: string; metadata?: AttachmentMetadata } | null;
  subject: string;
  body: string;
}

/** 從 Drive 連結取出檔案 ID：https://drive.google.com/file/d/<id>/view */
export function driveFileIdFromLink(link: string): string | null {
  const match = /\/file\/d\/([A-Za-z0-9_-]+)/.exec(link) ?? /[?&]id=([A-Za-z0-9_-]+)/.exec(link);
  return match ? match[1] : null;
}

export function buildReviewDraft(source: DraftSource): ReviewDraft {
  return {
    id: source.draftId,
    clubId: source.clubId,
    revision: String(source.revision),
    to: source.vendor.email ? [source.vendor.email] : [],
    cc: [],
    bcc: [],
    subject: source.subject,
    body: source.body,
    // ①一家廠商一個窗口（Email 欄），所以窗口 ID 就用廠商ID；寄前檢核（checkPreSend）會核對它
    contactId: source.vendor.email ? source.vendor.id : null,
    vendor: { id: source.vendor.id, name: source.vendor.name },
    event: { id: source.event.id, name: source.event.name, date: source.event.date, fields: {} },
    attachments: source.proposal
      ? [{ fileRef: source.proposal.fileId, version: source.proposal.version, ...(source.proposal.metadata ? { metadata: source.proposal.metadata } : {}) }]
      : [],
    links: [],
  };
}

/** 存進 mail_draft_revision 的內容與指紋（格式見 lib/mail-storage/README.md） */
export function serialize(draft: ReviewDraft): { content: string; digest: string } {
  const result = serializeDraftVersion(draft);
  if (!result.ok) throw new Error(`draft_serialize_${result.code}`);
  return { content: Buffer.from(result.value.bytes).toString("utf8"), digest: result.value.sha256 };
}

/** 從 mail_draft_revision 讀回來，驗證指紋與歸屬後才使用 */
export function deserialize(
  row: { content: string; digest: string },
  expected: { draftId: string; clubId: string; revision: number },
): ReviewDraft | null {
  const result = verifyDraftVersion(new TextEncoder().encode(row.content), {
    clubId: expected.clubId,
    draftId: expected.draftId,
    draftRevision: String(expected.revision),
    sha256: row.digest,
  });
  return result.ok ? result.value.envelope.draft : null;
}

export type EditCheck = { ok: true; subject: string; body: string } | { ok: false; message: string };

export function checkEdit(subject: unknown, body: unknown): EditCheck {
  const s = typeof subject === "string" ? subject.replace(/[\r\n]+/gu, " ").trim() : "";
  const b = typeof body === "string" ? body.replace(/\r\n/gu, "\n").trim() : "";
  if (!s) return { ok: false, message: "主旨不能空白" };
  if (!b) return { ok: false, message: "內文不能空白" };
  if ([...s].length > SUBJECT_MAX) return { ok: false, message: `主旨最多 ${SUBJECT_MAX} 字` };
  if ([...b].length > BODY_MAX) return { ok: false, message: `內文最多 ${BODY_MAX} 字` };
  return { ok: true, subject: s, body: b };
}
