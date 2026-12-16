// 首頁 Agent 的分配工具（M7）：list_members（只讀）、propose_assignment、suggest_assignment。
// 兩個工具都只「讀資料＋產生確認卡」，不寫入（D-038）；公關長按「確認分配」時，
// 卡片才呼叫 /api/assignments，由伺服器用最新資料再檢查一次後寫入。
// 平均分配的計算是 lib/assignments/split.ts 的純函式，不交給 AI。

import { jsonSchema, tool } from "ai";

import { checkAssignment } from "../assignments/rules.ts";
import { evenSplit } from "../assignments/split.ts";

export interface AgentMember {
  email: string;
  /** 顯示名稱；沒有填個人資料時是 email */
  name: string;
  role: "pr_lead" | "member";
}

/** 只有讀取：這個介面刻意沒有任何寫入的方法 */
export interface AssignmentToolDeps {
  actorEmail: string;
  loadVendors(): Promise<readonly { id: string; name: string; stopContact: boolean; email?: string | null }[]>;
  loadEvents(): Promise<readonly { id: string; name: string; status: string }[]>;
  listMembers(): Promise<readonly AgentMember[]>;
  listAssignments(eventId: string): Promise<readonly { vendorId: string; assigneeEmail: string }[]>;
}

/** 分配確認卡：single＝把指定廠商分給一個人；plan＝平均分配方案（每人分到哪幾家，可以在卡片上調整） */
export interface AssignmentCard {
  kind: "single" | "plan";
  eventId: string;
  eventName: string;
  groups: { assigneeEmail: string; vendors: { id: string; name: string; current: string | null }[] }[];
  /** 不能分配的廠商與原因（停止聯絡、已分配） */
  skipped: { id: string; name: string; reason: string }[];
  /** 卡片上「改分給誰」的選單 */
  members: AgentMember[];
}

const MAX_CARDS = 3;
const SELF = ["我", "我自己", "自己", "me", "myself"];

/** 依 email、顯示名稱或「我自己」找成員；找不到或不只一個人時回傳 null */
export function resolveMember(members: readonly AgentMember[], query: string, actorEmail: string): AgentMember | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  if (SELF.includes(q)) return members.find((m) => m.email === actorEmail.toLowerCase()) ?? null;
  const exact = members.filter((m) => m.email === q || m.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const partial = members.filter((m) => m.name.toLowerCase().includes(q) || m.email.split("@")[0] === q);
  return partial.length === 1 ? partial[0] : null;
}

export function assignmentTools(deps: AssignmentToolDeps, cards: AssignmentCard[]) {
  async function context(eventId: string) {
    const [events, vendors, members, assignments] = await Promise.all([
      deps.loadEvents(), deps.loadVendors(), deps.listMembers(), deps.listAssignments(eventId),
    ]);
    const event = events.find((e) => e.id === eventId && e.status !== "歷史");
    return { event, vendors, members, current: new Map(assignments.map((a) => [a.vendorId, a.assigneeEmail])) };
  }

  return {
    list_members: tool({
      description:
        "列出社團目前的成員名單（只讀）：名字、Email、角色（公關長／組員）、是不是使用者本人（isMe）。" +
        "使用者要把廠商分給「我跟兩個組員」「大家」「某某人」之類時，先用這個工具查有哪些人，再用 propose_assignment 或 suggest_assignment。" +
        "這個工具不會新增、移除或修改任何成員。",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const me = deps.actorEmail.trim().toLowerCase();
        const members = await deps.listMembers();
        return {
          total: members.length,
          members: members.map((m) => ({
            name: m.name, email: m.email, role: m.role === "pr_lead" ? "公關長" : "組員", isMe: m.email.toLowerCase() === me,
          })),
        };
      },
    }),

    propose_assignment: tool({
      description:
        "使用者要把指定的廠商分配給某位成員（含公關長自己）時使用，例如「把示範咖啡、範例文具分給王小明」。分配以活動為單位。" +
        "這個工具只會在對話裡顯示一張分配確認卡，要等使用者按「確認分配」才會寫入；工具本身不會分配、不會寫入任何資料。",
      inputSchema: jsonSchema<{ eventId: string; vendorIds: string[]; assignee: string }>({
        type: "object",
        properties: {
          eventId: { type: "string", description: "活動ID，例如 E-0001（不知道就先用 list_events 查）" },
          vendorIds: { type: "array", items: { type: "string" }, maxItems: 50, description: "廠商ID，例如 V-0001（不知道就先用 list_vendors 查）" },
          assignee: { type: "string", description: "成員的 email 或名字；分給使用者自己就填「我自己」" },
        },
        required: ["eventId", "vendorIds", "assignee"],
        additionalProperties: false,
      }),
      execute: async ({ eventId, vendorIds, assignee }) => {
        const { event, vendors, members, current } = await context(eventId);
        if (!event) return { status: "不能分配", reason: "找不到這個活動，請先用 list_events 確認活動ID" };
        const member = resolveMember(members, assignee, deps.actorEmail);
        if (!member) return { status: "不能分配", reason: "找不到這位成員（或有不只一個人符合），請問使用者是哪一位", members: members.map((m) => m.name) };
        const ok: AssignmentCard["groups"][number]["vendors"] = [];
        const skipped: AssignmentCard["skipped"] = [];
        for (const id of [...new Set(vendorIds)].slice(0, 50)) {
          const vendor = vendors.find((v) => v.id === id);
          const checked = checkAssignment({ actorRole: "pr_lead", assigneeEmail: member.email, memberEmails: members.map((m) => m.email), vendor, event });
          if (!checked.ok) skipped.push({ id, name: vendor?.name ?? id, reason: checked.message });
          else ok.push({ id, name: vendor!.name, current: current.get(id) ?? null });
        }
        if (ok.length === 0) return { status: "不能分配", skipped };
        if (cards.length < MAX_CARDS) {
          cards.push({ kind: "single", eventId, eventName: event.name, groups: [{ assigneeEmail: member.email, vendors: ok }], skipped, members: [...members] });
        }
        return {
          status: "已顯示分配確認卡，等使用者按「確認分配」",
          assignee: member.name, vendors: ok.map((v) => v.name),
          reassigned: ok.filter((v) => v.current && v.current !== member.email).map((v) => v.name),
          skipped: skipped.map((s) => `${s.name}：${s.reason}`),
        };
      },
    }),

    suggest_assignment: tool({
      description:
        "使用者要把某活動還沒分配的廠商平均分給大家時使用，例如「幫我把耶誕舞會還沒分配的廠商平均分給大家」。" +
        "分法由程式算好（平均分配、排除要求停止聯絡的廠商、已分配的不重分），在對話裡顯示彙整確認卡，使用者可以在卡片上調整，按「全部確認」才會寫入；工具本身不會寫入。" +
        "沒指定人時預設分給所有組員（社團沒有組員時才分給公關長）。",
      inputSchema: jsonSchema<{ eventId: string; assignees?: string[] }>({
        type: "object",
        properties: {
          eventId: { type: "string", description: "活動ID" },
          assignees: { type: "array", items: { type: "string" }, maxItems: 30, description: "要分給哪些人（email 或名字；「我自己」代表使用者），可省略" },
        },
        required: ["eventId"],
        additionalProperties: false,
      }),
      execute: async ({ eventId, assignees }) => {
        const { event, vendors, members, current } = await context(eventId);
        if (!event) return { status: "不能分配", reason: "找不到這個活動，請先用 list_events 確認活動ID" };
        let people: AgentMember[];
        if (assignees && assignees.length > 0) {
          people = [];
          for (const a of assignees) {
            const m = resolveMember(members, a, deps.actorEmail);
            if (!m) return { status: "不能分配", reason: `找不到成員「${a}」，請問使用者是哪一位`, members: members.map((x) => x.name) };
            if (!people.includes(m)) people.push(m);
          }
        } else {
          const crew = members.filter((m) => m.role === "member");
          people = crew.length > 0 ? crew : members.filter((m) => m.role === "pr_lead");
        }
        const split = evenSplit(vendors, people.map((p) => p.email), new Set(current.keys()));
        const names = new Map(vendors.map((v) => [v.id, v.name]));
        const total = split.groups.reduce((n, g) => n + g.vendorIds.length, 0);
        if (total === 0) {
          return { status: "沒有需要分配的廠商", reason: "這個活動的廠商都已分配，或剩下的都要求停止聯絡", excluded: split.excluded.length };
        }
        if (cards.length < MAX_CARDS) {
          cards.push({
            kind: "plan", eventId, eventName: event.name,
            groups: split.groups.map((g) => ({ assigneeEmail: g.assigneeEmail, vendors: g.vendorIds.map((id) => ({ id, name: names.get(id) ?? id, current: null })) })),
            skipped: split.excluded.filter((e) => e.reason === "stop_contact").map((e) => ({ id: e.id, name: e.name, reason: "要求停止聯絡" })),
            members: [...members],
          });
        }
        return {
          status: "已顯示平均分配確認卡，等使用者調整後按「全部確認」",
          plan: split.groups.map((g) => ({ assignee: members.find((m) => m.email === g.assigneeEmail)?.name ?? g.assigneeEmail, count: g.vendorIds.length })),
          alreadyAssigned: split.excluded.filter((e) => e.reason === "already_assigned").length,
          stopContact: split.excluded.filter((e) => e.reason === "stop_contact").length,
        };
      },
    }),
  };
}
