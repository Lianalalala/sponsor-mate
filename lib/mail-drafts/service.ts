// 生成、修改、核准客製邀約信（12/11）。只能在伺服器端 import。
// 廠商、活動一律從社團試算表重新讀；收件人、附件由程式帶入，AI 只寫主旨與內文。

import { createHash } from "node:crypto";

import { withClubToken } from "../club-connect/fresh-token.ts";
import { connectedClubSummary } from "../club-connect/complete.ts";
import { getDb } from "../db/index.ts";
import { downloadFile } from "../drive/files.ts";
import { EventError, listEvents, type Lead } from "../events/service.ts";
import { openClubSheet } from "../import/club-sheet.ts";
import { readProfile } from "../onboarding/store.ts";
import { readExistingSheets } from "../sheets/existing-read.ts";
import type { LanguageModel } from "ai";
import { buildReviewDraft, checkEdit, driveFileIdFromLink } from "./compose.ts";
import { writeInvitation } from "./ai.ts";
import { approveDraft, createDraft, findDraftId, replaceDraft, saveEdit } from "./store.ts";

export async function loadVendors(lead: Lead) {
  const sheet = await openClubSheet({ id: lead.id, email: lead.email, name: "", role: "pr_lead", clubId: lead.clubId });
  if (sheet.status !== "ok") throw new EventError(sheet.status === "no_spreadsheet" ? "還沒有社團資料庫。" : "系統還沒設定好，請聯絡專案開發者。");
  return (await readExistingSheets(sheet.client)).vendors;
}

/** 企劃書 PDF 在同一次請求裡只下載一次 */
const pdfCache = new Map<string, Promise<Uint8Array | null>>();

/** 從社團試算表讀最新的廠商、活動、企劃書，請 AI 寫一封邀約信；回傳組 ReviewDraft 需要的資料 */
async function composeInvitation(lead: Lead, eventId: string, vendorId: string, model: LanguageModel) {
  const db = getDb();
  const [events, vendors, profile, club] = await Promise.all([
    listEvents(lead),
    loadVendors(lead),
    readProfile(db, lead.id),
    connectedClubSummary(db, lead.clubId),
  ]);
  const event = events.find((e) => e.id === eventId && e.status !== "歷史");
  if (!event) throw new EventError("找不到這個活動，請重新整理。");
  const vendor = vendors.find((v) => v.id === vendorId);
  if (!vendor) throw new EventError("找不到這家廠商，請重新整理。");
  if (vendor.stopContact) throw new EventError(`「${vendor.name}」要求停止聯絡，不能寄邀約信。`);
  if (!club) throw new EventError("社團還沒連接 Google 帳號。");

  const fileId = event.proposalLink ? driveFileIdFromLink(event.proposalLink) : null;
  let pdf: Uint8Array | null = null;
  if (fileId) {
    const key = `${lead.clubId}:${fileId}`;
    if (!pdfCache.has(key)) {
      pdfCache.set(key, (async () => {
        try {
          return await withClubToken(lead.clubId, (token) => downloadFile(token, fileId));
        } catch {
          return null;
        }
      })());
      setTimeout(() => pdfCache.delete(key), 10 * 60_000).unref?.();
    }
    pdf = await pdfCache.get(key)!;
  }

  // 企劃書要當附件寄出：寄信時要比對檔名、大小、SHA-256，讀不到就不建草稿（不然會建出寄不出去的信）
  if (fileId && !pdf) throw new EventError("讀不到這個活動的企劃書，請確認社團雲端上的檔案還在，再試一次。");
  const proposalVersion = event.proposalVersion || "v1";
  const metadata = pdf ? {
    fileName: `${event.name}_企劃書_${proposalVersion}.pdf`.replace(/[\u0000-\u001f\u007f/\\]/gu, "_"),
    contentType: "application/pdf",
    byteLength: pdf.byteLength,
    sha256: createHash("sha256").update(pdf).digest("hex"),
  } : undefined;

  const written = await writeInvitation(model, {
    club: { name: club.name, email: club.googleEmail },
    sender: { name: profile?.displayName ?? lead.email, title: profile?.title ?? null },
    event: { name: event.name, date: event.date, deadline: event.deadline, summary: event.summary, needs: event.needs },
    vendor: { name: vendor.name, contactPerson: vendor.contactPerson },
    proposalPdf: pdf,
  });
  const checked = checkEdit(written.subject, written.body);
  if (!checked.ok) throw new EventError("AI 寫的信格式不對，請再試一次。");

  return (draftId: string, revision: number) =>
    buildReviewDraft({
      draftId,
      clubId: lead.clubId,
      revision,
      vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
      event: { id: event.id, name: event.name, date: event.date },
      proposal: fileId ? { fileId, version: proposalVersion, metadata } : null,
      subject: checked.subject,
      body: checked.body,
    });
}

export async function generateDraft(
  lead: Lead,
  eventId: string,
  vendorId: string,
  model: LanguageModel,
): Promise<{ status: "created" | "exists"; draftId: string }> {
  const db = getDb();
  const existing = await findDraftId(db, lead.clubId, eventId, vendorId);
  if (existing) return { status: "exists", draftId: existing };
  const make = await composeInvitation(lead, eventId, vendorId, model);
  const draftId = await createDraft(db, { clubId: lead.clubId, eventId, vendorId, createdBy: lead.email, make: (id) => make(id, 1) });
  return { status: "created", draftId };
}

/**
 * 用試算表最新的廠商、活動資料重寫一封草稿（12/12：例如廠商改名後，舊草稿會被寄前檢核擋下）。
 * 存成新版本，舊的核准自動失效，要公關長重新看過再核准。已寄出或寄送中的信不能重寫。
 */
export async function regenerateDraft(lead: Lead, draftId: string, expectedRevision: number, model: LanguageModel): Promise<number> {
  const db = getDb();
  const row = await db.selectFrom("mail_draft").select(["vendor_id", "activity_id"])
    .where("id", "=", draftId).where("club_id", "=", lead.clubId).executeTakeFirst();
  if (!row) throw new EventError("找不到這封草稿，請重新整理。");
  const make = await composeInvitation(lead, row.activity_id, row.vendor_id, model);
  return replaceDraft(db, { clubId: lead.clubId, draftId, expectedRevision, actor: lead.email, make: (revision) => make(draftId, revision) });
}

export async function editDraft(lead: Lead, draftId: string, revision: number, subject: unknown, body: unknown): Promise<number> {
  const checked = checkEdit(subject, body);
  if (!checked.ok) throw new EventError(checked.message);
  return saveEdit(getDb(), { clubId: lead.clubId, draftId, expectedRevision: revision, actor: lead.email, subject: checked.subject, body: checked.body });
}

export async function approve(lead: Lead, draftId: string, revision: number): Promise<void> {
  await approveDraft(getDb(), { clubId: lead.clubId, draftId, revision, actor: lead.email });
}
