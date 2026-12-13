// 交易 A 鎖外要讀的社團試算表資料（①廠商、②活動）。只能在伺服器端 import。
// 每次寄送都重新讀，不用頁面上的快取；讀不到就 throw，交易 A 回 unavailable。

import { listEvents } from "../events/service.ts";
import { openClubSheet } from "../import/club-sheet.ts";
import { driveFileIdFromLink } from "../mail-drafts/compose.ts";
import { readExistingSheets } from "../sheets/existing-read.ts";
import type { SheetReference } from "./reference.ts";
import type { LoadSheetReference } from "./reserve.ts";

export const loadSheetReference: LoadSheetReference = async (who, ids): Promise<SheetReference> => {
  const lead = { id: who.userId, email: who.email, clubId: who.clubId };
  const sheet = await openClubSheet({ ...lead, name: "", role: who.role });
  if (sheet.status !== "ok") throw new Error(`club_sheet_${sheet.status}`);
  const [data, events] = await Promise.all([readExistingSheets(sheet.client), listEvents(lead)]);
  const vendor = data.vendors.find((v) => v.id === ids.vendorId) ?? null;
  const event = events.find((e) => e.id === ids.eventId) ?? null;
  return {
    clubId: who.clubId,
    vendor: vendor && { id: vendor.id, name: vendor.name, email: vendor.email, stopContact: vendor.stopContact },
    event: event && {
      id: event.id, name: event.name, date: event.date, status: event.status, proposalVersion: event.proposalVersion,
      proposalFileId: event.proposalLink ? driveFileIdFromLink(event.proposalLink) : null,
    },
  };
};
