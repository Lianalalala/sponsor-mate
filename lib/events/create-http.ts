// 建立活動 POST /api/events 的流程（不含登入、來源檢查；那些在 http.ts 的 guard）。
// AI 與寫入都用參數傳進來，測試可以換成假的（不呼叫 AI、不連試算表）。
//
// 活動簡介、合作需求以使用者送出的內容為準（12/16 F4）：
//   - 前端送 briefEdited=true：使用者改過這兩欄（包含故意清空），照送出的內容寫入，不呼叫 AI。
//   - briefEdited=false（或沒送）且兩欄都空：AI 剛才沒讀到，這裡再請 AI 讀一次企劃書；失敗就先留空。
//   - briefEdited=false 但有內容：照送出的內容寫入（就是畫面上 AI 整理、使用者看過的版本）。

import type { Lead } from "./service.ts";
import { checkProposalFile, EVENT_TEXT_MAX, validateEventInput, type EventInput } from "./input.ts";

export interface Proposal {
  fileName: string;
  bytes: Uint8Array;
}

export interface CreateEventDeps<Created> {
  /** 請 AI 讀企劃書，只用到簡介與合作需求 */
  readBrief: (bytes: Uint8Array) => Promise<{ summary: string; needs: string }>;
  createEvent: (lead: Lead, input: EventInput, proposal: Proposal) => Promise<Created>;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, error: string) => json({ error }, status);

export async function proposalFrom(form: FormData): Promise<Proposal | string> {
  const file = form.get("proposal");
  if (!(file instanceof File)) return "請上傳企劃書";
  const bytes = new Uint8Array(await file.arrayBuffer());
  return checkProposalFile(file.name, bytes) ?? { fileName: file.name, bytes };
}

/**
 * 「使用者已編輯簡介與合作需求」旗標。只收沒送、"true"、"false"；其他值一律當格式錯誤（回 null），
 * 不猜測，避免奇怪的值被當成「沒編輯」而讓 AI 蓋掉使用者的內容。
 */
export function parseBriefEdited(value: FormDataEntryValue | null): boolean | null {
  if (value === null) return false;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

/** 只有在使用者沒碰過、而且兩欄都空時才請 AI 讀；回傳要寫入的簡介與合作需求 */
export async function resolveBrief(
  current: { summary: string; needs: string },
  briefEdited: boolean,
  readBrief: () => Promise<{ summary: string; needs: string }>,
): Promise<{ summary: string; needs: string }> {
  if (briefEdited || current.summary || current.needs) return { summary: current.summary, needs: current.needs };
  try {
    const facts = await readBrief();
    return { summary: facts.summary.slice(0, EVENT_TEXT_MAX), needs: facts.needs.slice(0, EVENT_TEXT_MAX) };
  } catch {
    console.error("events: 建立時 AI 讀企劃書失敗，簡介與合作需求先留空");
    return { summary: "", needs: "" };
  }
}

export async function handleCreateEvent<Created>(form: FormData, lead: Lead, deps: CreateEventDeps<Created>): Promise<Response> {
  const proposal = await proposalFrom(form);
  if (typeof proposal === "string") return fail(400, proposal);
  const briefEdited = parseBriefEdited(form.get("briefEdited"));
  if (briefEdited === null) return fail(400, "資料格式不正確，請重新整理頁面再試。");
  const checked = validateEventInput(Object.fromEntries(["name", "date", "deadline", "status", "summary", "needs", "folderPath"].map((k) => [k, form.get(k)])));
  if (!checked.ok) return fail(400, checked.message);
  const input = checked.input;
  const brief = await resolveBrief(input, briefEdited, () => deps.readBrief(proposal.bytes));
  input.summary = brief.summary;
  input.needs = brief.needs;
  const created = await deps.createEvent(lead, input, proposal);
  return json({ ok: true, event: created });
}
