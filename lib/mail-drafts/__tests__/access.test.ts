import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Actor } from "../../events/http.ts";
import { authorizeDraft, type DraftAccessDeps } from "../access.ts";
import { createDraftHandlers, type DraftHandlerDeps } from "../handlers.ts";

const DRAFT = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const LEAD: Actor = { id: "u-lead", email: "lead@example.invalid", clubId: "club-1", role: "pr_lead" };
const WANG: Actor = { id: "u-wang", email: "wang@example.invalid", clubId: "club-1", role: "member" };

function accessDeps(membersCanSend = false): DraftAccessDeps {
  return {
    assigneeOf: async (eventId, vendorId) => (eventId === "E-0001" && vendorId === "V-0001" ? WANG.email : eventId === "E-0001" && vendorId === "V-0002" ? LEAD.email : null),
    draftTarget: async (id) => (id === DRAFT ? { eventId: "E-0001", vendorId: "V-0001" } : id === OTHER ? { eventId: "E-0001", vendorId: "V-0002" } : null),
    membersCanSend: async () => membersCanSend,
  };
}

function handlers(membersCanSend = false) {
  const calls: string[] = [];
  const deps: DraftHandlerDeps = {
    access: () => accessDeps(membersCanSend),
    model: async () => ({}) as never,
    generate: async () => { calls.push("generate"); return { status: "created", draftId: DRAFT }; },
    regenerate: async () => { calls.push("regenerate"); return 2; },
    edit: async () => { calls.push("edit"); return 2; },
    approve: async () => { calls.push("approve"); },
    submit: async () => { calls.push("submit"); },
    reject: async () => { calls.push("reject"); },
    card: async () => { calls.push("card"); return null; },
    current: async () => null,
  };
  const as = (actor: Actor) => createDraftHandlers(deps, (h) => (request: Request) => h(request, actor));
  return { as, calls };
}
const req = (body: object) => new Request("http://localhost/api/mail-drafts/x", { method: "POST", body: JSON.stringify(body) });

describe("草稿 API 的權限（M8）", () => {
  it("組員對沒分配給自己的廠商呼叫草稿 API → 403，而且沒有呼叫任何寫入", async () => {
    const { as, calls } = handlers(true);
    const h = as(WANG);
    const results = await Promise.all([
      h.generate(req({ eventId: "E-0001", vendorId: "V-0002" })),
      h.save(req({ draftId: OTHER, revision: 1, subject: "s", body: "b" })),
      h.approve(req({ draftId: OTHER, revision: 1 })),
      h.regenerate(req({ draftId: OTHER, revision: 1 })),
      h.submit(req({ draftId: OTHER, revision: 1 })),
      h.card(req({ draftId: OTHER })),
    ]);
    assert.deepEqual(results.map((r) => r.status), [403, 403, 403, 403, 403, 403]);
    assert.deepEqual(calls, []);
  });

  it("組員對分配給自己的廠商：可以生成、修改、送審", async () => {
    const { as, calls } = handlers();
    const h = as(WANG);
    assert.equal((await h.generate(req({ eventId: "E-0001", vendorId: "V-0001" }))).status, 200);
    assert.equal((await h.save(req({ draftId: DRAFT, revision: 1, subject: "s", body: "b" }))).status, 200);
    assert.equal((await h.submit(req({ draftId: DRAFT, revision: 1 }))).status, 200);
    assert.deepEqual(calls, ["generate", "edit", "submit"]);
  });

  it("沒有寄信權限的組員只能送審：核准（寄出的前一步）→ 403", async () => {
    const { as, calls } = handlers(false);
    const r = await as(WANG).approve(req({ draftId: DRAFT, revision: 1 }));
    assert.equal(r.status, 403);
    assert.match((await r.json()).error, /送公關長審核/);
    assert.deepEqual(calls, []);
  });

  it("社團開了「組員可自行寄信」：組員可以核准自己負責的信", async () => {
    const { as, calls } = handlers(true);
    assert.equal((await as(WANG).approve(req({ draftId: DRAFT, revision: 1 }))).status, 200);
    assert.deepEqual(calls, ["approve"]);
  });

  it("退回只有公關長可以，而且要寫原因；組員不能退回", async () => {
    const { as, calls } = handlers();
    assert.equal((await as(WANG).reject(req({ draftId: DRAFT, revision: 1, note: "x" }))).status, 403);
    assert.equal((await as(LEAD).reject(req({ draftId: DRAFT, revision: 1, note: "  " }))).status, 400);
    assert.equal((await as(LEAD).reject(req({ draftId: DRAFT, revision: 1, note: "補上活動日期" }))).status, 200);
    assert.deepEqual(calls, ["reject"]);
  });

  it("公關長：所有草稿都可以操作；公關長不用送審", async () => {
    const { as } = handlers();
    assert.equal((await as(LEAD).approve(req({ draftId: DRAFT, revision: 1 }))).status, 200);
    assert.equal((await as(LEAD).generate(req({ eventId: "E-0001", vendorId: "V-0001" }))).status, 200);
    assert.equal((await as(LEAD).submit(req({ draftId: DRAFT, revision: 1 }))).status, 400);
  });
});

describe("authorizeDraft：寄出（/api/mail-send 也用這個）", () => {
  it("組員沒有寄信權限 → 403；有權限但不是他的廠商 → 403；有權限、是他的 → 通過", async () => {
    assert.deepEqual(await authorizeDraft(accessDeps(false), WANG, { draftId: DRAFT }, "send"), { ok: false, status: 403, message: "社團還沒開放組員自行寄信，請按「送公關長審核」。" });
    assert.equal((await authorizeDraft(accessDeps(true), WANG, { draftId: OTHER }, "send")).ok, false);
    assert.equal((await authorizeDraft(accessDeps(true), WANG, { draftId: DRAFT }, "send")).ok, true);
  });
  it("組員查不到草稿 → 404（不透露是否存在於別人那裡）", async () => {
    const r = await authorizeDraft(accessDeps(true), WANG, { draftId: "00000000-0000-4000-8000-000000000000" }, "edit");
    assert.equal(r.ok ? 0 : r.status, 404);
  });
});
