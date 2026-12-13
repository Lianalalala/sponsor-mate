// 寄信時的附件來源（蘇的 AttachmentVersionSource）。只能在伺服器端 import。
// 附件資訊（檔名、類型、SHA-256）一律取自 Neon 裡核准的那一版草稿，不採用 Drive 回應；
// 檔案本身從社團 Drive 重新下載，蘇的 MIME 組裝會再算一次 SHA-256，對不上就不寄。

import type { Kysely } from "kysely";

import { withClubToken } from "../club-connect/fresh-token.ts";
import type { Database } from "../db/index.ts";
import { downloadFile } from "../drive/files.ts";
import { deserialize } from "../mail-drafts/compose.ts";
import type { AttachmentVersionRequest, AttachmentVersionSource, LockedAttachment } from "../mail-send/mime.ts";

export function driveAttachmentSource(db: Kysely<Database>): AttachmentVersionSource {
  return {
    async loadVersion(request: AttachmentVersionRequest): Promise<LockedAttachment> {
      const revision = Number(request.draftRevision);
      const row = await db.selectFrom("mail_draft_revision").select(["content", "digest"])
        .where("draft_id", "=", request.draftId).where("club_id", "=", request.clubId).where("revision", "=", revision)
        .executeTakeFirst();
      const draft = row ? deserialize(row, { draftId: request.draftId, clubId: request.clubId, revision }) : null;
      const file = draft?.attachments.find((a) => a.fileRef === request.fileRef && a.version === request.version);
      if (!file?.metadata) throw new Error("attachment_not_in_revision");
      const bytes = await withClubToken(request.clubId, (token) => downloadFile(token, request.fileRef));
      return {
        ...request,
        fileName: file.metadata.fileName,
        contentType: file.metadata.contentType,
        sha256: file.metadata.sha256,
        bytes,
      };
    },
  };
}
