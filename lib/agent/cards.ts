// 對話與待辦共用的信件卡片資料（M9）。卡片內容一律從 Neon 重新讀，不採用模型說的內容。只能在伺服器端 import。

import type { Kysely } from "kysely";

import type { Database } from "../db/index.ts";
import { listDrafts } from "../mail-drafts/store.ts";
import { loadDraftSummaries } from "../tasks/drafts.ts";
import type { DraftStatus } from "../tasks/status.ts";

/**
 * 卡片上主要按鈕是哪一種（M9）：
 *   send＝核准並寄出（公關長，或社團開了「組員可自行寄信」的組員）
 *   submit＝送公關長審核（沒有寄信權限的組員）
 *   review＝公關長看組員送審的信：核准並寄出／退回
 * 只決定畫面；API 會再檢查一次（lib/mail-drafts/access.ts）。
 */
export type CardMode = "send" | "submit" | "review";

export interface DraftCardData {
  id: string;
  eventId: string;
  eventName: string;
  revision: number;
  vendorName: string;
  to: string[];
  subject: string;
  body: string;
  /** 附件的版本標籤，例如 v1 */
  attachments: string[];
  approved: boolean;
  sendStatus: "sending" | "sent" | "failed" | "unknown" | null;
  status: DraftStatus;
  rejectNote: string | null;
  mode: CardMode;
}

export function cardMode(role: "pr_lead" | "member", membersCanSend: boolean, status: DraftStatus): CardMode {
  if (role === "pr_lead") return status === "in_review" ? "review" : "send";
  return membersCanSend ? "send" : "submit";
}

export async function loadDraftCards(
  db: Kysely<Database>,
  viewer: { clubId: string; role: "pr_lead" | "member"; membersCanSend: boolean },
  wanted: ReadonlyMap<string, string>,
  eventName: (eventId: string) => string,
): Promise<DraftCardData[]> {
  if (wanted.size === 0) return [];
  const summaries = new Map((await loadDraftSummaries(db, viewer.clubId)).map((s) => [s.draftId, s]));
  const byEvent = new Map<string, string[]>();
  for (const [draftId, eventId] of wanted) byEvent.set(eventId, [...(byEvent.get(eventId) ?? []), draftId]);
  const out: DraftCardData[] = [];
  for (const [eventId, ids] of byEvent) {
    const stored = (await listDrafts(db, viewer.clubId, eventId)).filter((d) => ids.includes(d.id));
    for (const d of stored) {
      const summary = summaries.get(d.id);
      const status = summary?.state.status ?? "draft";
      const send = status === "sent" || status === "sending" || status === "unknown" || status === "failed" ? status : null;
      out.push({
        id: d.id, eventId, eventName: eventName(eventId), revision: d.revision,
        vendorName: d.draft.vendor.name ?? d.vendorId, to: [...d.draft.to], subject: d.draft.subject, body: d.draft.body,
        attachments: d.draft.attachments.map((a) => a.version ?? ""), approved: d.approved, sendStatus: send,
        status, rejectNote: summary?.state.rejectNote ?? null, mode: cardMode(viewer.role, viewer.membersCanSend, status),
      });
    }
  }
  return out;
}
