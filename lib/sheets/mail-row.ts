import { reconcileReview } from "../mail-review/index.ts";
import { serializeDraftVersion } from "../mail-storage/version-envelope.ts";
import { validGmailMessageId } from "../mail-send/result-checks.ts";
import { parseInstant } from "../rules/time.ts";
import { MAIL_COLUMNS, MAIL_KINDS } from "./schema.ts";
import type { MailWritebackCode, SentMailSnapshot } from "./mail-writeback-contract.ts";

export class MailRowError extends Error {
  readonly code: Extract<MailWritebackCode, "invalid_sent" | "missing_reference" | "invalid_metadata">;
  constructor(code: MailRowError["code"]) {
    super(`④資料不完整（${code}）`);
    this.name = "MailRowError";
    this.code = code;
  }
}
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
/** 輸入只能由可信 DAL 取得；source／API evidence 字串不能自證來源或持久化。 */
export function mapSentMailRow(snapshot: SentMailSnapshot): readonly string[] {
  const { attempt, draft, relation, execution, evidence } = snapshot;
  const encoded = serializeDraftVersion(draft);
  const checked = reconcileReview(snapshot.review, draft);
  if (snapshot.source !== "persisted_sent" || attempt.status !== "sent" || attempt.resolution !== null ||
    !validGmailMessageId(attempt.gmailMessageId) || evidence.kind !== "gmail_sent" || evidence.gmailMessageId !== attempt.gmailMessageId ||
    execution.attemptId !== attempt.id || execution.clubId !== attempt.binding.clubId ||
    !snapshot.dispatch || snapshot.dispatch.executionId !== execution.executionId ||
    snapshot.dispatch.executionVersion !== execution.version || snapshot.dispatch.httpStarted !== true ||
    snapshot.dispatch.resultVersion !== attempt.version || !Number.isSafeInteger(execution.version) || execution.version < 1 ||
    !Number.isSafeInteger(attempt.version) || attempt.version <= execution.version ||
    draft.clubId !== attempt.binding.clubId || draft.id !== attempt.binding.draftId || draft.revision !== attempt.binding.draftRevision ||
    draft.vendor.id !== attempt.binding.vendorId || draft.event.id !== attempt.binding.eventId ||
    !encoded.ok || encoded.value.sha256 !== attempt.binding.sha256 || !checked.ok || checked.review.status !== "approved") {
    throw new MailRowError("invalid_sent");
  }
  if (![snapshot.mailId, relation.recordId, snapshot.createdBy, snapshot.updatedBy, attempt.binding.actorId].every(text) ||
    relation.clubId !== attempt.binding.clubId || relation.vendorId !== attempt.binding.vendorId || relation.eventId !== attempt.binding.eventId ||
    !MAIL_KINDS.includes(snapshot.kind) || snapshot.kind === ("回覆補登" as string) || typeof snapshot.summary !== "string") {
    throw new MailRowError("invalid_metadata");
  }
  const timeValues = [snapshot.sentAt, snapshot.createdAt, snapshot.updatedAt, snapshot.review.approval.approvedAt, attempt.createdAt].map(parseInstant);
  if (timeValues.some(v => v === null)) throw new MailRowError("invalid_metadata");
  const [sentAt, createdAt, updatedAt, approvedAt, reservedAt] = timeValues as number[];
  if (createdAt > sentAt || sentAt > updatedAt || approvedAt > sentAt || reservedAt > sentAt) throw new MailRowError("invalid_metadata");
  const version = snapshot.contentVersion;
  if (!version || !text(version.reference)) throw new MailRowError("missing_reference");
  if (version.clubId !== draft.clubId || version.draftId !== draft.id || version.draftRevision !== draft.revision ||
    version.sha256 !== encoded.value.sha256) throw new MailRowError("invalid_metadata");
  if (snapshot.attachmentVersions.length !== draft.attachments.length || draft.attachments.some((file, i) => {
    const v = snapshot.attachmentVersions[i];
    return !text(file.fileRef) || !text(file.version) || !v || v.clubId !== draft.clubId || v.draftId !== draft.id ||
      v.draftRevision !== draft.revision || v.fileRef !== file.fileRef || v.version !== file.version ||
      !file.metadata || v.fileName !== file.metadata.fileName || v.contentType !== file.metadata.contentType ||
      v.byteLength !== file.metadata.byteLength || v.sha256 !== file.metadata.sha256 ||
      !text(v.fileName) || /[\r\n]/.test(v.fileName) || !/^[a-f0-9]{64}$/.test(v.sha256);
  })) throw new MailRowError("invalid_metadata");
  // 欄名／順序的唯一來源是 MAIL_COLUMNS；Record 型別會在漏欄或改名時令 tsc 失敗。
  const values: Record<typeof MAIL_COLUMNS[number], string> = {
    "信件 ID": snapshot.mailId,
    "往來 ID": relation.recordId,
    "活動 ID": relation.eventId,
    "信件方向": "寄出",
    "信件類型": snapshot.kind,
    "對方 Email": draft.to.join(", "),
    "主旨": draft.subject,
    "內容摘要": snapshot.summary,
    "完整內容版本參照": version.reference,
    "附件檔名": snapshot.attachmentVersions.map(v => v.fileName).join("\n"),
    "附件參照": snapshot.attachmentVersions.map(v => v.fileRef).join("\n"),
    "附件版本": snapshot.attachmentVersions.map(v => v.version).join("\n"),
    "審核狀態": "已核准",
    "核准版本旨文": encoded.value.sha256,
    "核准人": snapshot.review.approval.reviewerId,
    "核准時間": snapshot.review.approval.approvedAt,
    "寄送狀態": "成功",
    "寄送時間": snapshot.sentAt,
    "Gmail Message ID": attempt.gmailMessageId,
    "錯誤摘要": "",
    "寄送操作人": attempt.binding.actorId,
    "建立人": snapshot.createdBy,
    "建立時間": snapshot.createdAt,
    "最後更新人": snapshot.updatedBy,
    "最後更新時間": snapshot.updatedAt,
  };
  return Object.freeze(MAIL_COLUMNS.map(column => values[column]));
}
