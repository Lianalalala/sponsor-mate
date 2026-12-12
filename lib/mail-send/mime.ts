// Node 內部 MIME 核心；正式使用須經 delivery.ts 的 server-only 邊界。
import { createHash, randomUUID } from "node:crypto";
import type { ReviewDraft } from "../mail-review/types.ts";

export interface AttachmentVersionRequest {
  readonly clubId: string;
  readonly draftId: string;
  readonly draftRevision: string;
  readonly fileRef: string;
  readonly version: string;
}
export interface LockedAttachment extends AttachmentVersionRequest {
  readonly fileName: string;
  readonly contentType: string;
  /** 由可信不可變版本索引提供，不能採用下載回應自報的 checksum。 */
  readonly sha256: string;
  readonly bytes: Uint8Array;
}
export interface AttachmentVersionSource {
  /** 須驗證社團、版本與存取權；禁止將任意 URL 直接當成附件下載來源。 */
  loadVersion(request: AttachmentVersionRequest): Promise<LockedAttachment>;
}
export class MailMimeError extends Error {
  readonly code: "invalid_header" | "invalid_attachment" | "invalid_message";
  constructor(code: MailMimeError["code"]) {
    super(`郵件封裝失敗（${code}）`);
    this.name = "MailMimeError";
    this.code = code;
  }
}

const controls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
function header(value: string): string {
  if (!nonempty(value) || !value.isWellFormed() || controls.test(value)) throw new MailMimeError("invalid_header");
  return value;
}
/** 保守支援 ASCII addr-spec，不改寫核准地址，也不猜測 display name 或 SMTPUTF8。 */
export function assertMailbox(value: string): string {
  header(value);
  const atom = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
  const label = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
  if (value.length > 254 || !new RegExp(`^${atom}(?:\\.${atom})*@${label}(?:\\.${label})+$`).test(value)) {
    throw new MailMimeError("invalid_header");
  }
  return value;
}
function encodedWords(value: string): string {
  header(value);
  const chunks: string[] = [];
  let chunk = "";
  for (const char of value) {
    if (Buffer.byteLength(chunk + char, "utf8") > 42) { chunks.push(chunk); chunk = ""; }
    chunk += char;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map(c => `=?UTF-8?B?${Buffer.from(c, "utf8").toString("base64")}?=`).join("\r\n ");
}
const base64Lines = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
function filenameParameters(name: string): string {
  header(name);
  // RFC 2231 continuation，避免切斷 %XX；實際檔名只在 extended parameter 中。
  const encoded = encodeURIComponent(name).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const segments: string[] = [];
  let segment = "";
  for (const token of encoded.match(/%[A-F0-9]{2}|./g) ?? []) {
    if (segment.length + token.length > 45) { segments.push(segment); segment = ""; }
    segment += token;
  }
  segments.push(segment);
  return segments.map((s, i) => `filename*${i}*=${i === 0 ? "utf-8''" : ""}${s}`).join(";\r\n ");
}

/** 唯一文字轉換為 MIME 標準 CRLF；不增刪正文或重新生成內容。 */
export async function buildMailMime(input: {
  readonly draft: ReviewDraft;
  readonly from: string;
  readonly messageIdHeader: string;
  readonly date: string;
  readonly attachments: AttachmentVersionSource;
}): Promise<string> {
  const { draft } = input;
  const from = assertMailbox(input.from);
  header(input.messageIdHeader);
  if (!/^<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+>$/.test(input.messageIdHeader) ||
    input.messageIdHeader.length > 254) throw new MailMimeError("invalid_header");
  if (!draft.to.length || typeof draft.body !== "string" || !draft.body.trim() || !draft.body.isWellFormed()) throw new MailMimeError("invalid_message");
  const addresses = (name: string, list: readonly string[]) => list.length
    ? [`${name}: ${list.map(assertMailbox).join(",\r\n ")}`] : [];
  const headers = ["MIME-Version: 1.0", `From: ${from}`, ...addresses("To", draft.to),
    ...addresses("Cc", draft.cc), ...addresses("Bcc", draft.bcc), `Subject: ${encodedWords(draft.subject)}`,
    `Message-ID: ${input.messageIdHeader}`, `Date: ${header(input.date)}`];
  const textPart = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
    base64Lines(Buffer.from(draft.body.replace(/\r\n|\r|\n/g, "\r\n"), "utf8"))].join("\r\n");
  const parts: string[] = [];
  for (const file of draft.attachments) {
    const manifest = file.metadata;
    if (!nonempty(file.fileRef) || !nonempty(file.version) || !manifest ||
      !Number.isSafeInteger(manifest.byteLength) || manifest.byteLength < 1 ||
      !/^[a-f0-9]{64}$/.test(manifest.sha256)) throw new MailMimeError("invalid_attachment");
    const binding = { clubId: draft.clubId, draftId: draft.id, draftRevision: draft.revision,
      fileRef: file.fileRef, version: file.version };
    let loaded: LockedAttachment;
    try { loaded = await input.attachments.loadVersion(Object.freeze(binding)); }
    catch { throw new MailMimeError("invalid_attachment"); }
    if (!loaded || Object.entries(binding).some(([key, v]) => loaded[key as keyof AttachmentVersionRequest] !== v) ||
      !(loaded.bytes instanceof Uint8Array) || loaded.bytes.byteLength === 0 ||
      !/^[a-f0-9]{64}$/.test(loaded.sha256) ||
      !/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(loaded.contentType)) {
      throw new MailMimeError("invalid_attachment");
    }
    const bytes = Uint8Array.from(loaded.bytes);
    if (loaded.fileName !== manifest.fileName || loaded.contentType !== manifest.contentType ||
      bytes.byteLength !== manifest.byteLength || loaded.sha256 !== manifest.sha256 ||
      createHash("sha256").update(bytes).digest("hex") !== manifest.sha256) throw new MailMimeError("invalid_attachment");
    parts.push([`Content-Type: ${loaded.contentType}`, "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment;\r\n ${filenameParameters(loaded.fileName)}`, "", base64Lines(bytes)].join("\r\n"));
  }
  const boundary = `sponsor_mate_${randomUUID()}`;
  const mime = parts.length
    ? [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
      `--${boundary}`, textPart, ...parts.flatMap(p => [`--${boundary}`, p]), `--${boundary}--`, ""].join("\r\n")
    : [...headers, textPart, ""].join("\r\n");
  if (Buffer.byteLength(mime, "utf8") > 35_000_000) throw new MailMimeError("invalid_message");
  return Buffer.from(mime, "utf8").toString("base64url");
}
