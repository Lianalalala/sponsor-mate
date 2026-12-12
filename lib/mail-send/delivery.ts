import "server-only";

// 普通伺服器函式，沒有 use server／公開寄送路徑；Session 仍由正式 DAL 驗證。
export { createRegisteredGmailAdapter } from "./gmail-adapter.ts";
export type { ClubMailTokenProvider, ClubSenderSource, MailDeliveryStore } from "./gmail-adapter.ts";
export { getClubDeliveryDependencies } from "./club-delivery-deps.ts";
export type { ClubDeliveryDependencies } from "./club-delivery-deps.ts";
export type { AttachmentVersionSource, AttachmentVersionRequest, LockedAttachment } from "./mime.ts";
export { createGoogleMailWritebackWorker } from "../sheets/mail-writeback.ts";
export { createMailWritebackKickoff } from "../sheets/mail-writeback-kickoff.ts";
export type { MailWritebackKickoffResult, MailWritebackRunner } from "../sheets/mail-writeback-kickoff.ts";
export type * from "../sheets/mail-writeback-contract.ts";
