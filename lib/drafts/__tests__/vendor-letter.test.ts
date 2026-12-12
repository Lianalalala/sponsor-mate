import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MANUAL_APPROVAL_NOTICE, MANUAL_LETTER_NOTICE, prepareVendorLetter } from "../vendor-letter.ts";
import { copyVendorLetter, hasUnfilledLetterSignature, recipientCandidate } from "../vendor-letter-copy.ts";
import { loadWorkspaceCatalog, type WorkspaceCatalogDeps } from "../../workspace/catalog-core.ts";
import { SHEET_DEFINITIONS, SHEET_NAMES } from "../../sheets/schema.ts";
import type { CurrentUser } from "../../current-member.ts";

const originalFetch = globalThis.fetch;
beforeEach(() => { globalThis.fetch = async () => { throw new Error("No real services allowed in vendor letter tests"); }; });
afterEach(() => { globalThis.fetch = originalFetch; });

function fixture(club = "club-a") {
  let user: CurrentUser | null = { name: "離線組員", email: `fixture-${club}@example.invalid`, clubId: club, role: "member" };
  const tables = new Map(SHEET_DEFINITIONS.map(sheet => [sheet.title as string, [[...sheet.columns], sheet.columns.map(() => "說明")]]));
  function append(sheetName: string, values: Record<string, string>) {
    const sheet = SHEET_DEFINITIONS.find(s => s.title === sheetName)!;
    tables.get(sheetName)!.push(sheet.columns.map(c => values[c] ?? ""));
  }
  append(SHEET_NAMES.vendors, { 廠商ID: `${club}-vendor`, 廠商名稱: `${club} 中文廠商`, 聯絡窗口: "採購窗口",
    主要聯絡方式: "Email", Email: "contact@example.invalid", 廠商主動要求停止聯絡: "否" });
  append(SHEET_NAMES.events, { 活動ID: `${club}-event`, 活動名稱: `${club} 成果展`, 活動日期: "2026-12-18", 活動簡介: "社團成果交流", 合作需求: "活動用品贊助" });
  const reads: string[] = [];
  let bindingClub = club;
  const deps: WorkspaceCatalogDeps = {
    getCurrentUser: async () => user,
    getConnection: async headers => {
      assert.equal(headers.get("Cookie"), "offline-session");
      return { status: "ready", clubId: bindingClub, client: { readValues: async range => {
        reads.push(range); return structuredClone(tables.get(range.slice(1, -1))!);
      } } };
    },
  };
  return { tables, reads, deps, user: (next: CurrentUser | null) => { user = next; },
    binding: (next: string) => { bindingClub = next; },
    load: () => loadWorkspaceCatalog(new Headers({ Cookie: "offline-session", "X-Club-Id": "attacker" }), deps) };
}
async function ready() {
  const h = fixture();
  const source = await h.load();
  const result = prepareVendorLetter(source, "club-a-vendor", "club-a-event");
  assert.equal(result.status, "ready");
  assert.ok(result.status === "ready");
  return { h, source, letter: result.letter };
}

describe("正式社團資料 → 基本招商信（無寫入、無 Gmail）", () => {
  it("以既有 Session／社團綁定讀①②③，公版帶入真實選擇資料，保持未核准草稿", async () => {
    const { h, letter } = await ready();
    assert.deepEqual(h.reads, [`'${SHEET_NAMES.vendors}'`, `'${SHEET_NAMES.events}'`, `'${SHEET_NAMES.records}'`]);
    assert.equal(letter.vendorName, "club-a 中文廠商");
    assert.equal(letter.contactName, "採購窗口");
    assert.match(letter.draft.subject, /club-a 成果展/);
    for (const value of ["2026-12-18", "社團成果交流", "活動用品贊助", "採購窗口"]) assert.ok(letter.draft.body.includes(value));
    assert.equal(letter.draft.status, "draft");
    assert.equal(letter.draft.perMessageApproval, "not_approved");
    assert.match(letter.draft.body, /請補上社團名稱/);
    assert.ok(!letter.draft.body.includes("已附上"));
  });

  it("活動可不選，缺少日期／需求不造資料，也不把個人登入名稱當社團名稱", async () => {
    const { source } = await ready();
    const result = prepareVendorLetter(source, "club-a-vendor");
    assert.ok(result.status === "ready");
    assert.equal(result.letter.activityId, "");
    assert.ok(!result.letter.draft.body.includes("2026-12-18"));
    assert.ok(!result.letter.draft.body.includes("離線組員"));
    assert.ok(!result.letter.draft.body.includes("活動日期："));
  });

  it("來源僅有 LINE／電話不推測 Email；保留聯絡資訊供核對", async () => {
    const h = fixture();
    const columns = SHEET_DEFINITIONS.find(s => s.title === SHEET_NAMES.vendors)!.columns;
    const row = h.tables.get(SHEET_NAMES.vendors)![2];
    row[columns.indexOf("Email")] = "";
    row[columns.indexOf("主要聯絡方式")] = "LINE";
    row[columns.indexOf("主要聯絡資訊")] = "fixture_line";
    const result = prepareVendorLetter(await h.load(), "club-a-vendor");
    assert.ok(result.status === "ready");
    assert.equal(result.letter.recipientCandidate, null);
    assert.equal(result.letter.contactInfo, "fixture_line");
  });

  it("兩社團並行各自使用資料；另一社團的廠商或活動 ID 無法借用", async () => {
    const [a, b] = await Promise.all([fixture("club-a").load(), fixture("club-b").load()]);
    assert.equal(prepareVendorLetter(a, "club-b-vendor").status, "vendor_not_found");
    assert.equal(prepareVendorLetter(b, "club-a-vendor").status, "vendor_not_found");
    assert.equal(prepareVendorLetter(a, "club-a-vendor", "club-b-event").status, "activity_not_found");
    const own = prepareVendorLetter(b, "club-b-vendor"); assert.ok(own.status === "ready");
    assert.equal(own.letter.vendorName, "club-b 中文廠商");
  });

  it("空表保持空資料；找不到的 ID 不產生替代廠商或草稿", async () => {
    const h = fixture(); h.tables.get(SHEET_NAMES.vendors)!.splice(2);
    const result = await h.load();
    assert.equal(prepareVendorLetter(result, "").status, "no_vendor");
    assert.equal(prepareVendorLetter(result, "club-a-vendor").status, "vendor_not_found");
  });

  for (const stop of ["是", "true", "", "不確定"]) {
    it(`停止聯絡／狀態未確認（${stop}）：不產生可複製招商信`, async () => {
      const h = fixture(); const columns = SHEET_DEFINITIONS.find(s => s.title === SHEET_NAMES.vendors)!.columns;
      h.tables.get(SHEET_NAMES.vendors)![2][columns.indexOf("廠商主動要求停止聯絡")] = stop;
      assert.deepEqual(prepareVendorLetter(await h.load(), "club-a-vendor"), { status: "contact_blocked" });
    });
  }

  for (const status of ["not_signed_in", "no_club", "forbidden", "needs_setup", "authorization_required", "read_failed", "data_invalid", "unavailable"] as const) {
    it(`既有讀取失敗狀態 ${status} 不被當成空表或成功`, () => {
      assert.deepEqual(prepareVendorLetter({ status }, "club-a-vendor"), { status });
    });
  }

  it("未登入／無權限不讀表；綁定跨社團也不讀表", async () => {
    const anonymous = fixture(); anonymous.user(null);
    assert.equal(prepareVendorLetter(await anonymous.load(), "club-a-vendor").status, "not_signed_in");
    assert.deepEqual(anonymous.reads, []);
    const forbidden = fixture(); forbidden.user({ name: "fixture", email: "fixture@example.invalid", clubId: "club-a", role: null });
    assert.equal(prepareVendorLetter(await forbidden.load(), "club-a-vendor").status, "forbidden");
    assert.deepEqual(forbidden.reads, []);
    const cross = fixture(); cross.binding("club-b");
    assert.equal(prepareVendorLetter(await cross.load(), "club-a-vendor").status, "forbidden");
    assert.deepEqual(cross.reads, []);
  });

  it("中文與特殊字元保留為文字；名稱換行不能注入主旨", async () => {
    const h = fixture(); h.tables.get(SHEET_NAMES.vendors)![2][1] = "中文 <script>測試</script> & 企業";
    const result = prepareVendorLetter(await h.load(), "club-a-vendor"); assert.ok(result.status === "ready");
    assert.ok(result.letter.draft.subject.includes("<script>"));
    h.tables.get(SHEET_NAMES.vendors)![2][1] = "中文\r\nBcc:bad@example.invalid";
    assert.equal(prepareVendorLetter(await h.load(), "club-a-vendor").status, "incomplete");
  });
});

describe("Email 核對與主動複製", () => {
  it("實際生成的公版尚未補署名：即使收件人已確認，正文與全部仍零剪貼簿寫入", async () => {
    const { letter } = await ready();
    assert.equal(hasUnfilledLetterSignature(letter.draft.body), true);
    let calls = 0;
    const edits = { subject: letter.draft.subject, body: letter.draft.body, recipientConfirmed: true };
    for (const part of ["body", "all"] as const) {
      assert.deepEqual(await copyVendorLetter(letter, edits, part, async () => { calls++; }), { status: "blocked", reason: "signature_placeholder" });
    }
    assert.equal(calls, 0);
    assert.equal(letter.draft.status, "draft");
    assert.equal(letter.draft.perMessageApproval, "not_approved");
  });
  it("只加換行／空白或全形括號仍是公版提示，不能冒充已補署名", async () => {
    const { letter } = await ready();
    const body = "邀請合作\n［請補上社團名稱、\n 寄件人姓名與聯絡方式 ］";
    assert.equal(hasUnfilledLetterSignature(body), true);
    assert.deepEqual(await copyVendorLetter(letter, { subject: "主旨", body, recipientConfirmed: true }, "body", async () => assert.fail()),
      { status: "blocked", reason: "signature_placeholder" });
  });
  it("替換提示後複製當下正文與全部內容，不更改草稿或核准狀態", async () => {
    const { letter } = await ready();
    const body = letter.draft.body.replace("[請補上社團名稱、寄件人姓名與聯絡方式]", "離線測試社團\n測試寄件人\nfixture@example.invalid");
    assert.equal(hasUnfilledLetterSignature(body), false);
    const edits = { subject: "修改後主旨", body, recipientConfirmed: true };
    const copies: string[] = [];
    for (const part of ["body", "all"] as const) assert.deepEqual(await copyVendorLetter(letter, edits, part, async text => { copies.push(text); }), { status: "copied" });
    assert.deepEqual(copies, [body, `收件人：contact@example.invalid\n主旨：修改後主旨\n\n${body}`]);
    assert.equal(hasUnfilledLetterSignature(letter.draft.body), true, "沒有自動保存編輯或改寫來源草稿");
    assert.equal(letter.draft.perMessageApproval, "not_approved");
  });
  it("署名提示不阻擋單獨複製主旨或已核對收件人，也不阻擋一般聯絡資訊文字", async () => {
    const { letter } = await ready();
    const edits = { subject: letter.draft.subject, body: letter.draft.body, recipientConfirmed: true };
    const copies: string[] = [];
    for (const part of ["subject", "recipient"] as const) assert.deepEqual(await copyVendorLetter(letter, edits, part, async text => { copies.push(text); }), { status: "copied" });
    assert.deepEqual(copies, [letter.draft.subject, "contact@example.invalid"]);
    assert.equal(hasUnfilledLetterSignature("請回覆合作意願。\n社團名稱：測試社團\n寄件人姓名：測試人員\n聯絡方式：fixture@example.invalid"), false);
  });
  for (const email of ["", "example.invalid", "a@", "a@example.invalid,b@example.invalid", "窗口 <a@example.invalid>",
    "a@example.invalid\r\nBcc:b@example.invalid", "a..b@example.invalid", ".a@example.invalid", "a@-example.invalid", "a@example..invalid"]) {
    it(`無效或混合 Email 不成為收件人：${JSON.stringify(email)}`, () => { assert.equal(recipientCandidate(email), null); });
  }
  it("接受完整單一格式，但未經人工核對仍不能複製收件人／全部", async () => {
    const { letter } = await ready();
    assert.equal(recipientCandidate(" Contact+club@Example.invalid "), "Contact+club@Example.invalid");
    let calls = 0;
    for (const part of ["recipient", "all"] as const) {
      assert.deepEqual(await copyVendorLetter(letter, { subject: "主旨", body: "正文", recipientConfirmed: false }, part, async () => { calls++; }), { status: "blocked" });
    }
    assert.equal(calls, 0);
  });
  it("主動操作複製目前編輯值，不複製舊公版；複製不會變成已寄出或已核准", async () => {
    const { letter } = await ready(); const before = structuredClone(letter);
    const copied: string[] = [];
    const edits = { subject: "修改後中文主旨 & 合作", body: "修改後正文\n第二行", recipientConfirmed: true };
    for (const part of ["subject", "recipient", "body", "all"] as const) {
      assert.deepEqual(await copyVendorLetter(letter, edits, part, async text => { copied.push(text); }), { status: "copied" });
    }
    assert.deepEqual(copied, [edits.subject, "contact@example.invalid", edits.body,
      `收件人：contact@example.invalid\n主旨：${edits.subject}\n\n${edits.body}`]);
    assert.deepEqual(letter, before);
    assert.equal(letter.draft.status, "draft"); assert.equal(letter.draft.perMessageApproval, "not_approved");
  });
  it("無 Email 可複製主旨／正文；即使偽造確認勾選仍不能複製地址", async () => {
    const { letter } = await ready(); const noEmail = { ...letter, recipientCandidate: null };
    const edits = { subject: "主旨", body: "正文", recipientConfirmed: true };
    assert.deepEqual(await copyVendorLetter(noEmail, edits, "recipient", async () => assert.fail()), { status: "blocked" });
    assert.deepEqual(await copyVendorLetter(noEmail, edits, "body", async text => { assert.equal(text, "正文"); }), { status: "copied" });
  });
  it("空白主旨／正文與換行主旨不可複製；剪貼簿拒絕不能回假成功", async () => {
    const { letter } = await ready();
    for (const edits of [{ subject: "", body: "正文", recipientConfirmed: true }, { subject: "主旨", body: " ", recipientConfirmed: true },
      { subject: "主旨\r\nBcc:private", body: "正文", recipientConfirmed: true }]) {
      assert.deepEqual(await copyVendorLetter(letter, edits, "all", async () => assert.fail()), { status: "blocked" });
    }
    assert.deepEqual(await copyVendorLetter(letter, { subject: "主旨", body: "正文", recipientConfirmed: true }, "body",
      async () => { throw new Error("private browser clipboard error"); }), { status: "unavailable" });
    assert.ok(MANUAL_LETTER_NOTICE.includes("沒有代為寄送") && MANUAL_LETTER_NOTICE.includes("手動登錄"));
    assert.ok(MANUAL_APPROVAL_NOTICE.includes("逐封確認"));
  });
});
