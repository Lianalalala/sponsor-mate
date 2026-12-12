import assert from "node:assert/strict";
import { generateDraft } from "../../../drafts/index.ts";
import type { ReviewDraft } from "../../../mail-review/index.ts";
import type { OfflineMailContext } from "./offline-flow.ts";

export type Mutable<T> = T extends readonly (infer U)[] ? Mutable<U>[] :
  T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;
const mutableClone = <T>(value: T) => structuredClone(value) as Mutable<T>;

export function mailFixture(): Mutable<OfflineMailContext> {
  const generated = generateDraft({
    kind: "initial_invitation", subject: "{{活動}}合作邀約", body: "{{窗口}}您好：\n{{需求}}",
  }, { 活動: "虛構社團成果展", 窗口: "虛構窗口", 需求: "希望洽談虛構活動用品贊助。" });
  assert.ok(generated.ok);
  assert.equal(generated.draft.perMessageApproval, "not_approved");
  const draft: ReviewDraft = {
    id: "draft-a", revision: "draft-v1", clubId: "club-a",
    subject: generated.draft.subject, body: generated.draft.body,
    to: ["contact@example.invalid"], cc: [], bcc: [], contactId: "contact-a",
    vendor: { id: "vendor-a", name: "虛構廠商" },
    event: { id: "event-a", name: "虛構社團成果展", date: "2026-12-20", fields: { venue: "虛構場地" } },
    attachments: [{ fileRef: "fixture-proposal", version: "v1" }],
    links: [{ url: "https://files.example.invalid/proposal", resourceVersion: "file-v1" }],
  };
  return mutableClone<OfflineMailContext>({
    source: "trusted_server", draft, review: null,
    vendor: { clubId: draft.clubId, vendorId: draft.vendor.id!, revision: "vendor-v1",
      stopContact: { status: "confirmed", value: false } },
    history: [], quota: { source: "mail_send_attempt", clubId: draft.clubId, date: "2026-12-01", used: 0, complete: true },
    preSend: {
      references: {
        revision: "reference-v1", vendor: { status: "confirmed", value: structuredClone(draft.vendor) },
        contact: { status: "confirmed", value: {
          id: draft.contactId, vendorId: draft.vendor.id, email: draft.to[0], validity: "current",
        } },
        event: { status: "confirmed", value: structuredClone(draft.event) },
      },
      policy: {
        requiredEventFields: ["venue"], linksRequired: true,
        attachments: { requirement: "required", expected: { status: "confirmed", value: structuredClone(draft.attachments) } },
      },
      evidence: { source: "trusted_server", links: [{
        ...draft.links[0], draftId: draft.id, draftRevision: draft.revision, referenceRevision: "reference-v1",
        recipientEmail: draft.to[0], attachmentSnapshot: structuredClone(draft.attachments),
        reviewerId: "evidence-reviewer-a", checkedAt: "2026-12-01T09:59:00+08:00",
        availability: "reachable", access: "allowed",
      }] },
    },
  });
}
