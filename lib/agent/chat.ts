// 首頁 Agent（12/12 第一版）：公關長打字或按建議指令，Agent 用下面的工具幫忙做一件事。只能在伺服器端 import。
//
// 工具都是重用現有功能（讀活動／廠商、寫邀約信草稿、查寄送狀態），沒有新規則。
// Agent 不能核准、不能寄信（逐封人工審核，D-002／D-034）：要寄的信一律附連結，讓公關長到邀約信頁自己按。
// 可計算的事（額度、狀態）由程式算好交給 Agent，Agent 只負責整理成回答。

import { isStepCount, streamText, jsonSchema, tool, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import { sql } from "kysely";

import { getDb } from "../db/index.ts";
import { listEvents, type Lead } from "../events/service.ts";
import { listDrafts } from "../mail-drafts/store.ts";
import { generateDraft, loadVendors, regenerateDraft } from "../mail-drafts/service.ts";
import { sendStatusByDraft } from "../mail-send-store/status.ts";
import { DAILY_SEND_LIMIT } from "../rules/daily-limit.ts";
import { toTaipeiDate } from "../rules/time.ts";
import { previewVendor, previewVendorUpdate, type VendorPatch, type VendorPreview } from "../vendors/add.ts";
import { listAssignments } from "../assignments/store.ts";
import type { MemberRole } from "../members.ts";
import { loadDraftCards, type DraftCardData } from "./cards.ts";
import { doneLabel, progressLabel, runningLabel, type AgentEvent } from "./steps.ts";
import { memberCanWorkOn, selectTools } from "./tool-policy.ts";
import { listRoster } from "../members-page/roster.ts";
import { assignmentTools, type AgentMember, type AssignmentCard } from "./assignment-tools.ts";
import { createEventCardFor, type CreateEventCard } from "./create-event-card.ts";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
export interface AgentLink {
  label: string;
  href: string;
}
/** 對話裡的信件卡片（M9：卡片上的主要按鈕依角色是「核准並寄出」或「送公關長審核」） */
export type AgentDraftCard = DraftCardData;
/** 首頁 Agent 的使用者：公關長或組員（M8） */
export type AgentActor = Lead & { role: MemberRole; name: string };
export interface AgentReply {
  text: string;
  links: AgentLink[];
  drafts: AgentDraftCard[];
  /** 新增廠商確認卡：公關長按「確認新增」才會寫進① */
  vendors: VendorPreview[];
  /** 修改廠商確認卡：列出改前→改後，公關長按「確認修改」才會寫進① */
  vendorUpdates: VendorUpdateCard[];
  /** 建立活動卡片：公關長在卡片上傳企劃書、按「建立活動」才會寫進活動紀錄（Agent 自己不能建立） */
  createEvent: CreateEventCard | null;
  /** 分配確認卡：公關長按「確認分配」才會寫入（M7） */
  assignments: AssignmentCard[];
}
export interface VendorUpdateCard {
  id: string;
  name: string;
  patch: VendorPatch;
  changes: { column: string; before: string; after: string }[];
}

const MAX_TURNS = 20;
const MAX_CHARS = 4000;
const MAX_DRAFTS_PER_CALL = 5;
const MAX_CARDS = 6;

const SEND_LABEL = { sent: "已寄出", unknown: "寄送結果待確認", sending: "寄送中", failed: "上次沒寄出" } as const;

/**
 * agentModel：判斷要用哪個工具、整理回答（首頁 Agent，預設 Sonnet）。
 * model：工具裡實際寫邀約信用的模型（維持 D-035 的預設，例如 Haiku）。
 */
export async function runAgent(input: {
  actor: AgentActor; model: LanguageModel; agentModel: LanguageModel; turns: ChatTurn[];
  /** M6 P1：串流給前端（文字逐字出現、工具步驟）；不給就只回傳最後結果 */
  onEvent?: (event: AgentEvent) => void;
}): Promise<AgentReply> {
  const { actor, model } = input;
  const emit = input.onEvent ?? (() => {});
  const lead: Lead = { id: actor.id, email: actor.email, clubId: actor.clubId };
  const isLead = actor.role === "pr_lead";
  const db = getDb();
  // 組員只能看／寫分配給自己的廠商：工具裡一律用這份清單再檢查（不能只靠 prompt）
  let mineCache: Promise<{ eventId: string; vendorId: string; assigneeEmail: string }[]> | null = null;
  const mine = () => (mineCache ??= listAssignments(db, lead.clubId).then((rows) => rows.filter((a) => a.assigneeEmail === lead.email.toLowerCase())));
  const allowed = async (eventId: string, vendorId: string) => isLead || memberCanWorkOn(await mine(), lead.email, eventId, vendorId);
  const links = new Map<string, AgentLink>();
  /** 要在回答下方顯示成卡片的草稿：draftId → eventId */
  const cardIds = new Map<string, string>();
  const vendorCards: VendorPreview[] = [];
  const updateCards: VendorUpdateCard[] = [];
  let createEventCard: CreateEventCard | null = null;
  const assignmentCards: AssignmentCard[] = [];
  let vendorCache: ReturnType<typeof loadVendors> | null = null;
  const vendorsOnce = () => (vendorCache ??= loadVendors(lead));
  let eventNames: Map<string, string> | null = null;

  async function events() {
    const rows = (await listEvents(lead)).filter((e) => e.status !== "歷史");
    eventNames = new Map(rows.map((e) => [e.id, e.name]));
    return rows;
  }
  const mailLink = async (eventId: string) => {
    if (!eventNames) await events();
    if (isLead) links.set(eventId, { label: `打開「${eventNames!.get(eventId) ?? eventId}」的邀約信`, href: `/mail?event=${encodeURIComponent(eventId)}` });
    else links.set("tasks", { label: "打開我的待辦", href: "/tasks" });
  };

  const tools = {
    ...assignmentTools({
      actorEmail: lead.email,
      loadVendors: vendorsOnce,
      loadEvents: () => events(),
      listMembers: async () => (await listRoster(db, lead.clubId)).map((m): AgentMember => ({ email: m.email, name: m.displayName || m.email, role: m.role })),
      listAssignments: async (eventId) => (await listAssignments(db, lead.clubId, eventId)).map((a) => ({ vendorId: a.vendorId, assigneeEmail: a.assigneeEmail })),
    }, assignmentCards),

    list_events: tool({
      description: "列出社團這學期的活動（不含歷史活動）：活動ID、名稱、日期、狀態、企劃書版本。",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const rows = await events();
        // 「沒有活動」只看這個工具的結果：0 筆才出建立活動卡片（D-039）
        if (!isLead && rows.length === 0) return { events: [], note: "目前沒有任何活動，請公關長先建立活動" };
        const card = createEventCardFor("no_events", rows);
        if (card) {
          createEventCard = card;
          return { events: [], note: "目前沒有任何活動，已在回答下方顯示建立活動卡片" };
        }
        return {
          events: rows.map((e) => ({
            id: e.id, name: e.name, date: e.date, status: e.status, deadline: e.deadline || null, proposalVersion: e.proposalVersion || null,
          })),
        };
      },
    }),

    show_create_event_card: tool({
      description: "使用者說要建立（新增）活動時使用：在回答下方顯示一張建立活動卡片，讓使用者上傳企劃書、確認欄位後自己按「建立活動」。這個工具不會建立活動、不會寫入任何資料，也不用填活動內容。",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        createEventCard ??= createEventCardFor("requested", []);
        return { status: "已顯示建立活動卡片，等使用者上傳企劃書並按「建立活動」" };
      },
    }),

    list_vendors: tool({
      description: "查社團的廠商（廠商名單）：廠商ID、名稱、有沒有 Email、是否要求停止聯絡。可用關鍵字篩選名稱。",
      inputSchema: jsonSchema<{ query?: string }>({
        type: "object", properties: { query: { type: "string", description: "廠商名稱關鍵字，可省略" } }, additionalProperties: false,
      }),
      execute: async ({ query }) => {
        const q = (query ?? "").trim().toLowerCase();
        let vendors = (await vendorsOnce()).filter((v) => !q || v.name.toLowerCase().includes(q));
        if (!isLead) {
          const assigned = await mine();
          vendors = vendors.filter((v) => assigned.some((a) => a.vendorId === v.id));
          return {
            total: vendors.length, note: "只列出分配給你的廠商",
            vendors: vendors.slice(0, 60).map((v) => ({ id: v.id, name: v.name, hasEmail: Boolean(v.email), stopContact: v.stopContact, eventIds: assigned.filter((a) => a.vendorId === v.id).map((a) => a.eventId) })),
          };
        }
        return { total: vendors.length, vendors: vendors.slice(0, 60).map((v) => ({ id: v.id, name: v.name, hasEmail: Boolean(v.email), stopContact: v.stopContact })) };
      },
    }),

    list_invitations: tool({
      description: "列出邀約信草稿與狀態（待核准／已核准／已寄出／寄送結果待確認）。給 eventId 只看那個活動，不給就看全部活動。",
      inputSchema: jsonSchema<{ eventId?: string }>({
        type: "object", properties: { eventId: { type: "string", description: "活動ID，例如 E-0001" } }, additionalProperties: false,
      }),
      execute: async ({ eventId }) => {
        const all = await events();
        const targets = eventId ? all.filter((e) => e.id === eventId) : all;
        const out = [];
        for (const event of targets) {
          const drafts = [];
          for (const d of await listDrafts(db, lead.clubId, event.id)) if (await allowed(event.id, d.vendorId)) drafts.push(d);
          if (drafts.length === 0) continue;
          const status = await sendStatusByDraft(db, lead.clubId, drafts.map((d) => d.id));
          await mailLink(event.id);
          out.push({
            eventId: event.id, eventName: event.name,
            drafts: drafts.map((d) => {
              const sent = status.get(d.id);
              if ((!sent || sent === "failed") && cardIds.size < MAX_CARDS) cardIds.set(d.id, event.id);
              return {
                vendor: d.draft.vendor.name, subject: d.draft.subject, hasEmail: d.draft.to.length > 0,
                status: sent && sent !== "failed" ? SEND_LABEL[sent] : d.approved ? "已核准、還沒寄" : d.invalidated ? "改過、要重新核准" : "待核准",
              };
            }),
          });
        }
        return out;
      },
    }),

    write_invitations: tool({
      description: `幫某個活動的指定廠商各寫一封客製邀約信草稿（一次最多 ${MAX_DRAFTS_PER_CALL} 家）。已有草稿的廠商會略過。寫完的草稿要由公關長到邀約信頁檢查、核准、寄出；這個工具不會寄信。`,
      inputSchema: jsonSchema<{ eventId: string; vendorIds: string[] }>({
        type: "object",
        properties: {
          eventId: { type: "string", description: "活動ID，例如 E-0001" },
          vendorIds: { type: "array", items: { type: "string" }, description: "廠商ID，例如 V-0001", maxItems: MAX_DRAFTS_PER_CALL },
        },
        required: ["eventId", "vendorIds"],
        additionalProperties: false,
      }),
      execute: async ({ eventId, vendorIds }, { toolCallId }) => {
        const results = [];
        const targets = vendorIds.slice(0, MAX_DRAFTS_PER_CALL);
        for (const [index, vendorId] of targets.entries()) {
          if (targets.length > 1) emit({ type: "step", id: toolCallId, state: "running", label: progressLabel(index, targets.length) });
          if (!(await allowed(eventId, vendorId))) {
            results.push({ vendorId, result: "這家廠商在這個活動沒有分配給你，不能寫信；請找公關長分配" });
            continue;
          }
          try {
            const r = await generateDraft(lead, eventId, vendorId, model);
            if (cardIds.size < MAX_CARDS) cardIds.set(r.draftId, eventId);
            results.push({ vendorId, result: r.status === "created" ? "寫好了，已顯示成卡片" : "已經有草稿，略過（已顯示成卡片）" });
          } catch (error) {
            results.push({ vendorId, result: error instanceof Error && error.name === "EventError" ? error.message : "寫信失敗" });
          }
        }
        await mailLink(eventId);
        return results;
      },
    }),

    rewrite_invitation: tool({
      description: "用社團試算表最新的廠商、活動資料，重寫某家廠商在某活動的邀約信（例如廠商改名、Email 或企劃書換版後，舊草稿寄前檢核不會過）。存成新版本，舊的核准會失效，要公關長在卡片上重新確認。已寄出或寄送中的信不能重寫。",
      inputSchema: jsonSchema<{ eventId: string; vendorId: string }>({
        type: "object",
        properties: { eventId: { type: "string", description: "活動ID" }, vendorId: { type: "string", description: "廠商ID" } },
        required: ["eventId", "vendorId"],
        additionalProperties: false,
      }),
      execute: async ({ eventId, vendorId }) => {
        if (!(await allowed(eventId, vendorId))) return { status: "不能重寫", reason: "這家廠商在這個活動沒有分配給你" };
        const drafts = await listDrafts(db, lead.clubId, eventId);
        const target = drafts.find((d) => d.vendorId === vendorId);
        if (!target) return { status: "找不到草稿", reason: "這家廠商在這個活動還沒有草稿，請用 write_invitations 寫新的" };
        try {
          const revision = await regenerateDraft(lead, target.id, target.revision, model);
          if (cardIds.size < MAX_CARDS) cardIds.set(target.id, eventId);
          await mailLink(eventId);
          return { status: `已重寫成第 ${revision} 版，已顯示成卡片，要重新核准` };
        } catch (error) {
          return { status: "重寫失敗", reason: error instanceof Error && (error.name === "EventError" || error.name === "DraftStoreError") ? error.message : "AI 暫時寫不出這封信" };
        }
      },
    }),

    propose_vendor: tool({
      description: "使用者要新增廠商時使用。先檢查名稱、Email 和是否跟廠商名單裡既有廠商重複，通過的話在對話裡顯示一張確認卡；要等使用者在卡片上按「確認新增」才會真的寫進廠商名單。這個工具本身不會寫入。",
      inputSchema: jsonSchema<{ name: string; email?: string; phone?: string; contactPerson?: string; industry?: string; note?: string }>({
        type: "object",
        properties: {
          name: { type: "string", description: "廠商名稱（必填）" },
          email: { type: "string" }, phone: { type: "string" },
          contactPerson: { type: "string", description: "聯絡窗口姓名" },
          industry: { type: "string", description: "產業類別" }, note: { type: "string", description: "備註" },
        },
        required: ["name"],
        additionalProperties: false,
      }),
      execute: async (input) => {
        const checked = await previewVendor(lead, input);
        if (!checked.ok) return { status: "不能新增", reason: checked.message };
        if (vendorCards.length < 3) vendorCards.push(checked.preview);
        return { status: "已顯示確認卡，等使用者按「確認新增」", preview: checked.preview };
      },
    }),

    propose_vendor_update: tool({
      description: "使用者要修改某家廠商的資料時使用（名稱、Email、電話、聯絡窗口、是否停止聯絡、備註）。先檢查會不會跟其他廠商重複，通過的話顯示一張「改前→改後」確認卡；要等使用者按「確認修改」才會寫進廠商名單。這個工具本身不會寫入。只填要改的欄位。",
      inputSchema: jsonSchema<{ id: string } & VendorPatch>({
        type: "object",
        properties: {
          id: { type: "string", description: "廠商ID，例如 V-0001（不知道就先用 list_vendors 查）" },
          name: { type: "string" }, email: { type: "string", description: "要清空就給空字串" }, phone: { type: "string" },
          contactPerson: { type: "string" }, stopContact: { type: "boolean", description: "true＝廠商要求停止聯絡" }, note: { type: "string" },
        },
        required: ["id"],
        additionalProperties: false,
      }),
      execute: async ({ id, ...patch }) => {
        if (Object.keys(patch).length === 0) return { status: "不能修改", reason: "沒有指定要改哪個欄位" };
        const checked = await previewVendorUpdate(lead, id, patch);
        if (!checked.ok) return { status: "不能修改", reason: checked.message };
        if (updateCards.length < 3) updateCards.push({ id, name: checked.name, patch, changes: checked.changes });
        return { status: "已顯示確認卡，等使用者按「確認修改」", changes: checked.changes };
      },
    }),

    today_send_quota: tool({
      description: `查今天（台灣時間）已用掉多少寄信額度。每社團每天上限 ${DAILY_SEND_LIMIT} 封，寄送中和結果待確認的信也算。`,
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const today = toTaipeiDate(new Date().toISOString())!;
        const row = await db.selectFrom("mail_send_attempt").select(sql<number>`count(*)::int`.as("used"))
          .where("club_id", "=", lead.clubId).where(sql`quota_date`, "=", sql`${today}::date`)
          .where("status", "in", ["sending", "unknown", "sent"]).executeTakeFirst();
        const used = row?.used ?? 0;
        return { date: today, used, limit: DAILY_SEND_LIMIT, remaining: Math.max(0, DAILY_SEND_LIMIT - used) };
      },
    }),
  };

  const messages: ModelMessage[] = input.turns.slice(-MAX_TURNS).map((t) => ({ role: t.role, content: t.content.slice(0, MAX_CHARS) }));
  const result = streamText({
    model: input.agentModel,
    // M8：只把這個角色能用的工具交給模型（組員沒有分配、建立活動、新增／修改廠商）
    tools: selectTools(tools, actor.role) as ToolSet,
    stopWhen: isStepCount(8),
    system: [
      "你是「Sponsor Mate」的 Agent，幫台灣大學社團的公關長處理招商贊助：查活動和廠商、寫邀約信草稿、追蹤寄送狀態。",
      `目前使用者：${actor.name || lead.email}（${isLead ? "公關長" : "組員"}）。全部用繁體中文回答，簡短、直接。`,
      ...(isLead ? [] : [
        "這位使用者是組員：只能查、寫分配給他的廠商的邀約信。他要求分配廠商、建立活動、新增或修改廠商時，直接說這要由公關長處理，不要假裝做得到。",
        "組員寫好的信會顯示成卡片：社團開放組員自行寄信時卡片上是「核准並寄出」，否則是「送公關長審核」，都要他自己按。",
      ]),
      "需要資料時一定先用工具查，不要猜或編造活動、廠商、數字。工具回傳的就是社團目前的資料。",
      "最重要的規則：這一輪沒有實際呼叫工具，就絕對不能說「已查過」「沒有重複」「已新增」「已寫好」這類話。不確定就先呼叫工具再回答；沒有對應的工具，就直接說你做不到，並告訴使用者可以在側邊欄哪裡手動處理。",
      "你寫好或列出的草稿，會自動以信件卡片顯示在你的回答下方，卡片上有完整內容和「編輯」「稍後再確認」「核准並寄出（或送公關長審核）」按鈕。你自己不能核准信件，也不能寄信；要寄就請使用者看過卡片後自己按。不用在回答裡重貼信件內容。",
      "使用者說「幫某活動寫邀約信」但沒指定廠商時：先查廠商和已有草稿，挑還沒寫過、有 Email、沒有要求停止聯絡的廠商，列出來問他要寫哪幾家；他說「全部」時一次最多寫 5 家，並告訴他還剩幾家。",
      "要求停止聯絡的廠商一律不能寫信。沒有 Email 的廠商可以寫草稿，但要提醒不能用系統寄出。",
      "使用者要新增廠商時用 propose_vendor；要修改廠商資料時用 propose_vendor_update。兩者都只會顯示確認卡，要使用者在卡片上按確認才寫入，所以不要說已經新增或修改完成。有相似名稱的既有廠商時要提醒。",
      "需要活動的事（例如寫邀約信、列活動）先用 list_events 查；工具回說沒有任何活動時，回答「目前還沒有任何活動，先建立一個活動吧！」，卡片會自動顯示在你的回答下方。沒呼叫 list_events 就不能說沒有活動。",
      "使用者說要建立活動時用 show_create_event_card。你不能自己建立活動，也不要問活動名稱、日期，卡片上會讓他上傳企劃書、確認欄位。不要說活動已經建立。",
      "收到「我剛在卡片上建立好活動」的訊息時：先用 list_events 確認，再直接接著做他原本的要求（例如寫邀約信就直接寫、出信件卡片），不要再問一次；原本的要求只是建立活動時，回覆活動已建立並建議下一步（例如寫邀約信）。",
      "使用者要把廠商分給某人（含他自己）時用 propose_assignment；要平均分給大家或分給幾個人時用 suggest_assignment（分法由程式算好）。兩者都只顯示確認卡，要使用者按確認才寫入，所以不要說已經分配完成。不知道活動或廠商ID就先用 list_events、list_vendors 查。",
      ...(isLead ? [
        "分配時要知道有哪些人，就用 list_members 查成員名單，不要請使用者提供 Email。使用者說的「我」「我自己」就是 list_members 裡 isMe 為 true 的那位（目前使用者）。",
        "例如「把廠商除以三，分給我跟兩個組員」：先用 list_members 查；組員剛好兩位就用 suggest_assignment，assignees 填「我自己」和那兩位組員的 Email；組員超過兩位時列出名字問要分給哪兩位；組員不到兩位時照實說明，問要不要只分給現有的人。",
      ] : []),
      "回答裡絕對不要出現系統內部編號，例如 V-0001、E-0001 這類廠商ID、活動ID（也不要放在括號裡）。提到廠商、活動、成員一律只用名稱；同名時用其他資訊（例如 Email 有沒有填、活動日期）區分。ID 只在呼叫工具時使用。",
      "回答裡不要出現 ①②③④⑤ 這類資料表編號，改說廠商名單、活動紀錄、往來紀錄、寄信紀錄、舊資料封存區。",
      "不要用任何 Markdown 語法（包括 **粗體**、# 標題、表格）；需要列點時用「・」開頭的短句。",
    ].join("\n"),
    messages,
    onError: ({ error }) => console.error("agent: 串流失敗", error instanceof Error ? error.name : "unknown"),
  });

  // 逐字把回答與工具步驟送給前端（步驟文字只有工具名稱與數字，不含資料內容）
  let streamed = "";
  for await (const part of result.stream) {
    if (part.type === "text-delta") {
      streamed += part.text;
      emit({ type: "text", text: part.text });
    } else if (part.type === "start-step" && streamed && !streamed.endsWith("\n")) {
      streamed += "\n";
      emit({ type: "text", text: "\n" });
    } else if (part.type === "tool-call") {
      emit({ type: "step", id: part.toolCallId, state: "running", label: runningLabel(part.toolName) });
    } else if (part.type === "tool-result") {
      emit({ type: "step", id: part.toolCallId, state: "done", label: doneLabel(part.toolName, part.output) });
    } else if (part.type === "tool-error") {
      emit({ type: "step", id: part.toolCallId, state: "error", label: `${runningLabel(part.toolName)}沒有完成` });
    } else if (part.type === "error") {
      throw part.error instanceof Error ? part.error : new Error("stream_error");
    }
  }

  // 卡片內容一律從 Neon 重新讀（不採用模型說的內容）
  if (cardIds.size > 0 && !eventNames) await events();
  const club = cardIds.size > 0 ? await db.selectFrom("club").select("members_can_send").where("id", "=", lead.clubId).executeTakeFirst() : undefined;
  const drafts = await loadDraftCards(db, { clubId: lead.clubId, role: actor.role, membersCanSend: Boolean(club?.members_can_send) }, cardIds,
    (eventId) => eventNames?.get(eventId) ?? eventId);

  const text = streamed.replace(/\*\*(.+?)\*\*/gu, "$1").trim();
  return { text: text || "我沒有找到可以回答的內容，可以換個說法再問一次嗎？", links: [...links.values()], drafts, vendors: vendorCards, vendorUpdates: updateCards, createEvent: createEventCard, assignments: assignmentCards };
}
