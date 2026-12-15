// M9 流程：草稿狀態（Neon）→ 待辦。只用假資料庫，不連線、不寄信。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createFakeDb } from "../../__tests__/helpers/fake-db.ts";
import { cardMode } from "../../agent/cards.ts";
import { LEAD_TOOLS, MEMBER_TOOLS } from "../../agent/tool-policy.ts";
import { computeTasks, type TaskInput } from "../compute.ts";
import { loadDraftSummaries } from "../drafts.ts";

const WANG = "wang@example.invalid";
const D1 = "11111111-1111-4111-8111-111111111111";

function db(opts: { reviews?: { action: string; revision: number; note?: string }[]; send?: string | null; approved?: number | null }) {
  return createFakeDb((q) => {
    if (q.sql.startsWith('select "id", "vendor_id"')) {
      return [{ id: D1, vendor_id: "V-0001", activity_id: "E-0001", current_revision: 1, approved_revision: opts.approved ?? null, created_by: WANG, updated_at: new Date("2026-12-15T00:00:00Z") }];
    }
    if (q.sql.includes('from "mail_review_event"')) {
      return (opts.reviews ?? []).map((r, i) => ({ draft_id: D1, revision: r.revision, action: r.action, note: r.note ?? null, created_at: new Date(Date.UTC(2026, 11, 15, 1, i)) }));
    }
    if (q.sql.includes('from "mail_send_attempt"')) return opts.send ? [{ draft_id: D1, status: opts.send }] : [];
    return [];
  }).db;
}

async function memberTasks(opts: Parameters<typeof db>[0]) {
  const drafts = await loadDraftSummaries(db(opts), "club-1");
  const input: TaskInput = {
    events: [{ id: "E-0001", name: "耶誕舞會", status: "招商中" }],
    vendors: [{ id: "V-0001", name: "示範咖啡", stopContact: false, hasEmail: true }],
    assignments: [{ eventId: "E-0001", vendorId: "V-0001", assigneeEmail: WANG }],
    drafts: drafts.map((d) => ({ draftId: d.draftId, eventId: d.eventId, vendorId: d.vendorId, status: d.state.status, rejectNote: d.state.rejectNote, createdBy: d.createdBy })),
    importNeedsReview: 0,
  };
  return Object.fromEntries(computeTasks("member", WANG, input).map((c) => [c.key, c.items.map((i) => i.draftId ?? i.vendorId)]));
}

describe("M9：信件卡片的三個動作與待辦", () => {
  it("按「稍後再確認」的草稿（沒送審、沒核准、沒寄出）會出現在待辦「草稿待確認」", async () => {
    assert.deepEqual(await memberTasks({}), { write: [], drafts: [D1], rejected: [] });
  });

  it("送公關長審核後：組員待辦不列（在等公關長），公關長待辦「待核准」出現同一封", async () => {
    assert.deepEqual(await memberTasks({ reviews: [{ action: "submit", revision: 1 }] }), { write: [], drafts: [], rejected: [] });
    const drafts = await loadDraftSummaries(db({ reviews: [{ action: "submit", revision: 1 }] }), "club-1");
    const lead = computeTasks("pr_lead", "lead@example.invalid", {
      events: [{ id: "E-0001", name: "耶誕舞會", status: "招商中" }],
      vendors: [{ id: "V-0001", name: "示範咖啡", stopContact: false, hasEmail: true }],
      assignments: [{ eventId: "E-0001", vendorId: "V-0001", assigneeEmail: WANG }],
      drafts: drafts.map((d) => ({ draftId: d.draftId, eventId: d.eventId, vendorId: d.vendorId, status: d.state.status, rejectNote: d.state.rejectNote, createdBy: d.createdBy })),
      importNeedsReview: 0,
    });
    assert.deepEqual(lead.find((c) => c.key === "approve")?.items.map((i) => i.draftId), [D1]);
  });

  it("公關長退回 → 組員待辦「送審被退回」", async () => {
    assert.deepEqual(await memberTasks({ reviews: [{ action: "submit", revision: 1 }, { action: "reject", revision: 1, note: "補上日期" }] }), { write: [], drafts: [], rejected: [D1] });
  });

  it("寄出成功後，待辦不再列出該廠商（寄送結果待確認也不再要寫信）", async () => {
    assert.deepEqual(await memberTasks({ approved: 1, send: "sent" }), { write: [], drafts: [], rejected: [] });
    assert.deepEqual(await memberTasks({ approved: 1, send: "unknown" }), { write: [], drafts: [], rejected: [] });
  });
});

describe("M9：卡片的主要按鈕與權限", () => {
  it("公關長＝核准並寄出；組員送審的信＝審核（核准並寄出／退回）；有寄信權限的組員＝核准並寄出；沒有＝送公關長審核", () => {
    assert.equal(cardMode("pr_lead", false, "draft"), "send");
    assert.equal(cardMode("pr_lead", false, "in_review"), "review");
    assert.equal(cardMode("member", true, "draft"), "send");
    assert.equal(cardMode("member", false, "draft"), "submit");
  });

  it("寄信 API 也用同一套權限檢查（組員沒有寄信權限、或不是他的廠商 → 擋下）", () => {
    const source = readFileSync(new URL("../../mail-send-store/http.ts", import.meta.url), "utf8");
    assert.match(source, /authorizeDraft\(dbDraftAccess\(getDb\(\), lead\.clubId\), lead, \{ draftId: b\.draftId \}, "send"\)/);
  });

  it("Agent 沒有任何寄出、核准、送審、退回的工具（chat.ts 與分配工具裡定義的工具都在清單內）", () => {
    const names = ["../../agent/chat.ts", "../../agent/assignment-tools.ts"].flatMap((f) =>
      [...readFileSync(new URL(f, import.meta.url), "utf8").matchAll(/^\s{4}(\w+): tool\(/gm)].map((m) => m[1]));
    assert.ok(names.length >= 10);
    for (const n of names) {
      assert.ok((LEAD_TOOLS as readonly string[]).includes(n), `${n} 不在工具清單`);
      assert.doesNotMatch(n, /approve|submit|reject|mail_send|send_mail|send_invitation/);
    }
    for (const n of MEMBER_TOOLS) assert.ok(names.includes(n));
  });
});
