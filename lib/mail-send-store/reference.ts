// 交易 A 用的「寄前檢核基準」：把社團試算表①廠商、②活動的目前資料，轉成蘇的
// checkMailSendPreflight 要的 vendor／preSend。純函式，不連 Sheets、不連資料庫。
//
// 試算表沒有版本號，所以用內容的 SHA-256 當版本：資料一改，版本就跟著變，
// 寄送作業登記時會把版本綁進 binding，之後可以追查當時用的是哪一份資料。

import { createHash } from "node:crypto";

import type { ReviewDraft } from "../mail-review/types.ts";
import type { SendGuardVendor } from "../mail-send/guards.ts";
import type { AttachmentData, PreSendInput } from "../pre-send/types.ts";

/** ①廠商的一列（lib/sheets/existing-read.ts 讀出來的欄位） */
export interface SheetVendor {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  readonly stopContact: boolean;
}

/** ②活動的一列（lib/events/service.ts 讀出來的欄位） */
export interface SheetEvent {
  readonly id: string;
  readonly name: string;
  readonly date: string;
  readonly status: string;
  readonly proposalVersion: string;
  /** 已從企劃書連結取出的 Drive 檔案 ID；沒有企劃書是 null */
  readonly proposalFileId: string | null;
}

/** 鎖外讀到的試算表資料；找不到就是 null（交由檢核擋下，不猜） */
export interface SheetReference {
  readonly clubId: string;
  readonly vendor: SheetVendor | null;
  readonly event: SheetEvent | null;
}

const sha256 = (value: unknown) => createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");

export function vendorRevision(vendor: SheetVendor): string {
  return sha256(["vendor-v1", vendor.id, vendor.name, vendor.email, vendor.stopContact]);
}

/**
 * 組出寄前檢核的 vendor 與 preSend。草稿只用來確認是同一家廠商、同一個活動，
 * 基準內容一律取自試算表，不採用草稿上的值。
 */
export function buildSendReference(
  reference: SheetReference,
  draft: Pick<ReviewDraft, "clubId" | "vendor" | "event">,
): { vendor: SendGuardVendor | null; preSend: Omit<PreSendInput, "draft"> } {
  const vendor = reference.clubId === draft.clubId && reference.vendor?.id === draft.vendor.id ? reference.vendor : null;
  const event = reference.clubId === draft.clubId && reference.event?.id === draft.event.id && reference.event.status !== "歷史"
    ? reference.event : null;

  const expected: AttachmentData[] = event?.proposalFileId ? [{ fileRef: event.proposalFileId, version: event.proposalVersion || "v1" }] : [];
  const references = vendor && event ? {
    revision: sha256(["reference-v1", vendorRevision(vendor), event.id, event.name, event.date, expected]),
    vendor: { status: "confirmed" as const, value: { id: vendor.id, name: vendor.name } },
    contact: vendor.email
      ? { status: "confirmed" as const, value: { id: vendor.id, vendorId: vendor.id, email: vendor.email, validity: "current" as const } }
      : { status: "unknown" as const, value: null },
    event: { status: "confirmed" as const, value: { id: event.id, name: event.name, date: event.date, fields: {} } },
  } : null;

  return {
    vendor: vendor ? {
      clubId: reference.clubId,
      vendorId: vendor.id,
      revision: vendorRevision(vendor),
      stopContact: { status: "confirmed", value: vendor.stopContact },
    } : null,
    preSend: {
      references,
      policy: {
        requiredEventFields: [],
        // 活動有企劃書就一定要附上那一版（邀約信的企劃書以 PDF 附件寄出）
        attachments: {
          requirement: event ? (expected.length > 0 ? "required" : "optional") : "unknown",
          expected: event ? { status: "confirmed", value: expected } : { status: "unknown", value: null },
        },
        linksRequired: false,
      },
      evidence: { source: "trusted_server", links: [] },
    },
  };
}
