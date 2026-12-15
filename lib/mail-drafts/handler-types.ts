// handlers.ts 用的型別（不 import 會連到 Google／Next 的模組，測試才能離線載入）。

import type { LanguageModel } from "ai";

import type { Lead } from "../events/service.ts";

export { DraftStoreError } from "./store.ts";

export type generateDraftFn = (lead: Lead, eventId: string, vendorId: string, model: LanguageModel) => Promise<{ status: "created" | "exists"; draftId: string }>;
export type regenerateDraftFn = (lead: Lead, draftId: string, expectedRevision: number, model: LanguageModel) => Promise<number>;
export type editDraftFn = (lead: Lead, draftId: string, revision: number, subject: unknown, body: unknown) => Promise<number>;
export type approveFn = (lead: Lead, draftId: string, revision: number) => Promise<void>;
