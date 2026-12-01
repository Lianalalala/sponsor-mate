import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateDraft } from "../../drafts/index.ts";
import { classifyInvitation, type MailRecord } from "../../rules/index.ts";
import type { MailReview, ReviewDraft } from "../../mail-review/index.ts";
import {
  createOfflineFlow, type OfflineFlowActor, type OfflineFlowDependencies, type OfflineMailContext,
  type SimulationBinding, type SimulationOutcome, type SimulationRecord,
} from "./helpers/offline-flow.ts";

type Mutable<T> = T extends readonly (infer U)[] ? Mutable<U>[] :
  T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;
const mutableClone = <T>(value: T) => structuredClone(value) as Mutable<T>;
const SUBMITTED_AT = "2026-12-01T10:00:00+08:00";
const APPROVED_AT = "2026-12-01T10:01:00+08:00";
const NOW = "2026-12-01T10:02:00+08:00";
const request = { draftId: "draft-a" };
const submitter: OfflineFlowActor = {
  id: "member-a", clubId: "club-a", canSubmitForReview: true, canApprove: false, canSend: false,
};
const reviewer: OfflineFlowActor = {
  id: "reviewer-a", clubId: "club-a", canSubmitForReview: true, canApprove: true, canSend: false,
};
const sender: OfflineFlowActor = {
  id: "sender-a", clubId: "club-a", canSubmitForReview: true, canApprove: false, canSend: true,
};

function fixture(): Mutable<OfflineMailContext> {
  const generated = generateDraft({
    kind: "initial_invitation", subject: "{{活動}}合作邀約", body: "{{窗口}}您好：\n{{需求}}",
  }, { 活動: "虛構社團成果展", 窗口: "虛構窗口", 需求: "希望洽談虛構活動用品贊助。" });
  assert.ok(generated.ok);
  assert.equal(generated.draft.perMessageApproval, "not_approved");
  const draft: ReviewDraft = {
    id: request.draftId, revision: "draft-v1", clubId: "club-a",
    subject: generated.draft.subject, body: generated.draft.body,
    to: ["contact@example.invalid"], cc: [], bcc: [], contactId: "contact-a",
    vendor: { id: "vendor-a", name: "虛構廠商" },
    event: { id: "event-a", name: "虛構社團成果展", date: "2026-12-20", fields: { venue: "虛構場地" } },
    attachments: [{ fileRef: "fixture-proposal", version: "v1" }],
    links: [{ url: "https://files.example.invalid/proposal", resourceVersion: "file-v1" }],
  };
  return mutableClone<OfflineMailContext>({
    draft, review: null,
    vendor: { clubId: draft.clubId, vendorId: draft.vendor.id!, revision: "vendor-v1",
      stopContact: { status: "confirmed", value: false } },
    history: [],
    preSend: {
      references: {
        revision: "reference-v1", vendor: { status: "confirmed", value: structuredClone(draft.vendor) },
        contact: { status: "confirmed", value: {
          id: draft.contactId, vendorId: draft.vendor.id, email: draft.to[0], validity: "current",
        } },
        event: { status: "confirmed", value: structuredClone(draft.event) },
      },
      policy: {
        requiredEventFields: ["venue"], linksRequired: true,
        attachments: { requirement: "required", expected: { status: "confirmed", value: structuredClone(draft.attachments) } },
      },
      evidence: { source: "trusted_server", links: [{
        ...draft.links[0], draftId: draft.id, draftRevision: draft.revision, referenceRevision: "reference-v1",
        recipientEmail: draft.to[0], attachmentSnapshot: structuredClone(draft.attachments),
        reviewerId: "evidence-reviewer-a", checkedAt: "2026-12-01T09:59:00+08:00",
        availability: "reachable", access: "allowed",
      }] },
    },
  });
}

// 僅在測試中建立的 Map／spy；不讀環境、檔案、網路，也不建立正式資料庫 schema。
function harness() {
  const state = {
    actor: sender as OfflineFlowActor | null, context: fixture(), at: NOW,
    outcome: "simulated_success" as SimulationOutcome,
    throwSender: false, failLoad: false, failRecord: false, wrongScope: false,
    sent: [] as ReviewDraft[], results: [] as SimulationRecord[],
    loadCalls: [] as string[], claimCalls: 0,
  };
  const attempts = new Map<string, { id: string; binding: SimulationBinding; outcome: "pending" | SimulationOutcome }>();
  const key = (binding: SimulationBinding) => JSON.stringify([binding.clubId, binding.draftId, binding.draftRevision]);
  const deps: OfflineFlowDependencies = {
    async getActor() { return structuredClone(state.actor); },
    async loadContext(clubId, draftId) {
      state.loadCalls.push(clubId);
      if (state.failLoad) throw new Error("mock read unavailable");
      if (clubId !== state.context.draft.clubId || draftId !== state.context.draft.id) return null;
      const context = structuredClone(state.context);
      if (state.wrongScope) context.draft.clubId = "club-b";
      return context;
    },
    async saveReview(clubId, draftId, review: MailReview) {
      assert.equal(clubId, state.context.draft.clubId);
      assert.equal(draftId, state.context.draft.id);
      state.context.review = mutableClone(review);
    },
    async claimSimulation(binding) {
      state.claimCalls++;
      if (attempts.has(key(binding))) return null;
      const id = `simulation-${attempts.size + 1}`;
      attempts.set(key(binding), { id, binding, outcome: "pending" });
      return id;
    },
    async simulateSend(message) {
      state.sent.push(message);
      if (state.throwSender) throw new Error("mock sender unavailable");
      return state.outcome;
    },
    async recordSimulation(record) {
      if (state.failRecord) throw new Error("mock result storage unavailable");
      const attempt = attempts.get(key(record.binding));
      assert.ok(attempt);
      assert.equal(attempt.id, record.attemptId);
      assert.deepEqual(attempt.binding, record.binding);
      attempt.outcome = record.outcome;
      state.results.push(structuredClone(record));
    },
    now() { return state.at; },
  };
  return { state, attempts, deps, flow: createOfflineFlow(deps) };
}
type Harness = ReturnType<typeof harness>;

async function approve(h: Harness) {
  h.state.actor = submitter;
  h.state.at = SUBMITTED_AT;
  const submitted = await h.flow.submit(request);
  assert.equal(submitted.status, "review_saved");
  assert.equal(h.state.context.review?.status, "pending_review");
  h.state.actor = reviewer;
  h.state.at = APPROVED_AT;
  const approved = await h.flow.approve(request);
  assert.equal(approved.status, "review_saved");
  assert.equal(h.state.context.review?.status, "approved");
  h.state.actor = sender;
  h.state.at = NOW;
}

describe("首次邀約離線整合（真核心、模擬身分／寄送／結果紀錄）", () => {
  it("未送審或未核准時不呼叫寄送器，也不自動產生核准", async () => {
    for (const pending of [false, true]) {
      const h = harness();
      if (pending) await h.flow.submit(request);
      const result = await h.flow.simulate(request);
      assert.equal(result.status, "blocked");
      assert.equal(h.state.context.review?.status ?? null, pending ? "pending_review" : null);
      assert.equal(h.state.sent.length, 0);
      assert.equal(h.attempts.size, 0);
    }
  });

  it("已核准草稿修改後，保存失效結果且寄送器零呼叫", async () => {
    const h = harness();
    await approve(h);
    h.state.context.draft.body += "修改後的虛構內容";
    h.state.context.draft.revision = "draft-v2";
    assert.equal((await h.flow.simulate(request)).status, "blocked");
    assert.equal(h.state.context.review?.status, "invalidated");
    assert.equal(h.state.sent.length, 0);
    assert.equal(h.attempts.size, 0);
  });

  it("核准後停止聯絡，仍重新讀取主檔並阻擋", async () => {
    const h = harness();
    await approve(h);
    h.state.context.vendor!.stopContact.value = true;
    assert.equal((await h.flow.simulate(request)).status, "blocked");
    assert.equal(h.state.sent.length, 0);
    assert.equal(h.attempts.size, 0);
  });

  const badPreSend: [string, (context: Mutable<OfflineMailContext>) => void][] = [
    ["缺活動日期", (c) => { c.draft.event.date = null; }],
    ["缺必要附件", (c) => { c.draft.attachments = []; }],
    ["附件版本不符", (c) => { c.preSend.policy.attachments.expected.value![0].version = "v2"; }],
    ["缺連結證據", (c) => { c.preSend.evidence = null; }],
    ["收件人無法存取", (c) => { c.preSend.evidence!.links[0].access = "denied"; }],
    ["窗口基準未知", (c) => { c.preSend.references!.contact.status = "unknown"; }],
    ["不可信證據", (c) => { c.preSend.evidence!.source = "untrusted"; }],
  ];
  for (const [label, mutate] of badPreSend) {
    it(`已完成核准仍不能跳過寄前檢核：${label}`, async () => {
      const h = harness();
      mutate(h.state.context);
      await approve(h);
      const result = await h.flow.simulate(request);
      assert.equal(result.status, "blocked");
      if (result.status === "blocked") assert.equal(result.reason, "pre_send");
      assert.equal(h.state.sent.length, 0);
      assert.equal(h.attempts.size, 0);
    });
  }

  it("生成、送審、明確核准後，只把同版本核准封包交給模擬寄送器一次", async () => {
    const h = harness();
    const { draft, history } = h.state.context;
    assert.equal(classifyInvitation({
      scope: { clubId: draft.clubId, vendorId: draft.vendor.id!, eventId: draft.event.id! },
      correspondences: [{ id: "relation-a", clubId: draft.clubId, vendorId: draft.vendor.id!,
        eventId: draft.event.id!, contactStatus: "未聯絡", processingDecision: "continue" }], mails: history,
    }).classification, "initial_invitation");
    assert.equal(draft.subject, "虛構社團成果展合作邀約");
    assert.equal(draft.body, "虛構窗口您好：\n希望洽談虛構活動用品贊助。");
    await approve(h);
    const result = await h.flow.simulate(request);
    assert.deepEqual(result, { scope: "offline_simulation_only", status: "simulated",
      outcome: "simulated_success", recorded: true });
    assert.equal(h.state.sent.length, 1);
    assert.deepEqual(h.state.sent[0], h.state.context.review!.snapshot);
    assert.ok(Object.isFrozen(h.state.sent[0]));
    assert.ok(Object.isFrozen(h.state.sent[0].attachments));
    assert.equal(h.state.results.length, 1);
    assert.equal(h.state.results[0].binding.draftRevision, draft.revision);
    assert.equal(h.state.results[0].binding.vendorRevision, "vendor-v1");
    assert.equal(h.state.results[0].binding.referenceRevision, "reference-v1");
    assert.equal(h.state.results[0].scope, "offline_simulation_only");
    assert.equal("gmailMessageId" in h.state.results[0], false);
    assert.deepEqual(h.state.context.history, [], "模擬成功不寫進正式成功歷史");
    const log = JSON.stringify(h.state.results);
    assert.equal(log.includes(draft.body), false);
    assert.equal(log.includes(draft.to[0]), false);
    assert.equal((await h.flow.simulate(request)).status, "blocked");
    assert.equal(h.state.sent.length, 1);
  });

  for (const mode of ["unknown", "throw", "malformed"] as const) {
    it(`模擬結果不明不重試，沿用相同記憶體作業也不得重送：${mode}`, async () => {
      const h = harness();
      await approve(h);
      if (mode === "unknown") h.state.outcome = "unknown";
      if (mode === "throw") h.state.throwSender = true;
      if (mode === "malformed") h.state.outcome = "unexpected" as SimulationOutcome;
      const result = await h.flow.simulate(request);
      assert.deepEqual(result, { scope: "offline_simulation_only", status: "simulated", outcome: "unknown", recorded: true });
      assert.equal(h.state.sent.length, 1);
      assert.equal(h.state.results[0].outcome, "unknown");
      const reloadedDriver = createOfflineFlow(h.deps);
      assert.equal((await reloadedDriver.simulate(request)).status, "blocked");
      assert.equal(h.state.sent.length, 1);
      assert.equal(h.attempts.size, 1);
    });
  }

  it("前端附帶合法形狀的核准及通過旗標，也不能取代模擬儲存的審核紀錄", async () => {
    const h = harness();
    await approve(h);
    const claimedReview = structuredClone(h.state.context.review);
    h.state.context.review = null;
    const result = await h.flow.simulate({ ...request, approved: true, canSend: true, review: claimedReview,
      preSendResult: { status: "pass" }, actor: reviewer });
    assert.equal(result.status, "blocked");
    assert.equal(h.state.sent.length, 0);
  });

  it("前端不能自報核准或寄送能力，核准能力也不等於寄送能力", async () => {
    const h = harness();
    h.state.actor = submitter;
    await h.flow.submit(request);
    assert.equal((await h.flow.approve({ ...request, actor: reviewer, canApprove: true })).status, "blocked");
    assert.equal(h.state.context.review?.status, "pending_review");
    await approve(h);
    h.state.actor = reviewer;
    const result = await h.flow.simulate({ ...request, actor: sender, canSend: true, role: "pr_lead" });
    assert.equal(result.status, "blocked");
    assert.equal(h.state.sent.length, 0);
  });

  it("前端不能把未知證據自報為 trusted_server／可存取", async () => {
    const h = harness();
    await approve(h);
    const claimedEvidence = structuredClone(h.state.context.preSend.evidence);
    h.state.context.preSend.evidence = null;
    assert.equal((await h.flow.simulate({ ...request, evidence: claimedEvidence, preSendResult: { status: "pass" } })).status, "blocked");
    assert.equal(h.state.sent.length, 0);
  });

  it("未登入、跨社團請求或 loader 回傳其他社團資料皆不放行", async () => {
    for (const mode of ["anonymous", "foreign_actor", "foreign_result"] as const) {
      const h = harness();
      await approve(h);
      if (mode === "anonymous") h.state.actor = null;
      if (mode === "foreign_actor") h.state.actor = { ...sender, clubId: "club-b" };
      if (mode === "foreign_result") h.state.wrongScope = true;
      assert.equal((await h.flow.simulate({ ...request, clubId: "club-a" })).status, "blocked");
      assert.equal(h.state.sent.length, 0);
      if (mode === "foreign_actor") assert.equal(h.state.loadCalls.at(-1), "club-b");
    }
  });

  it("可信模擬資料讀取失敗時不回退到前端資料，也不回傳完整內容或原始錯誤", async () => {
    const h = harness();
    await approve(h);
    h.state.failLoad = true;
    const result = await h.flow.simulate({ ...request, draft: h.state.context.draft, review: h.state.context.review });
    assert.deepEqual(result, { scope: "offline_simulation_only", status: "blocked", reason: "load_unavailable" });
    assert.equal(h.state.sent.length, 0);
  });

  it("每日額度已暫停時，即使核准與寄前檢核符合也不呼叫寄送器", async () => {
    const h = harness();
    await approve(h);
    h.state.context.history = Array.from({ length: 30 }, (_, index): MailRecord => ({
      id: `history-${index}`, clubId: "club-a", correspondenceId: "relation-a", eventId: "event-a",
      direction: "寄出", kind: "首次邀約", status: "成功", sentAt: "2026-12-01T09:00:00+08:00",
      gmailMessageId: `offline-history-${index}`,
    }));
    const result = await h.flow.simulate(request);
    assert.equal(result.status, "blocked");
    if (result.status === "blocked") assert.equal(result.reason, "quota");
    assert.equal(h.state.sent.length, 0);
    assert.equal(h.state.claimCalls, 0);
  });

  it("結果記錄失敗不重送，未決作業保留且模擬成功不冒充已確認結果", async () => {
    const h = harness();
    await approve(h);
    h.state.failRecord = true;
    assert.deepEqual(await h.flow.simulate(request), { scope: "offline_simulation_only", status: "simulated",
      outcome: "simulated_success", recorded: false });
    assert.equal(h.state.sent.length, 1);
    assert.equal(h.state.results.length, 0);
    assert.equal([...h.attempts.values()][0].outcome, "pending");
    assert.equal((await createOfflineFlow(h.deps).simulate(request)).status, "blocked");
    assert.equal(h.state.sent.length, 1);
    assert.deepEqual(h.state.context.history, []);
  });
});
