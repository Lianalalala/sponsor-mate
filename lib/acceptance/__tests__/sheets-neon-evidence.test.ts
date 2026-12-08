import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prepareSheetsEvidence, validateSheetsEvidence } from "../sheets-neon-evidence.ts";

const COMMIT = "a".repeat(40); // 離線假 SHA，不是憑證。
const TIME = "2026-12-08T22:00:00+08:00";
const template = () => prepareSheetsEvidence(COMMIT, "controlled_e2e", TIME);
const invalid = (value: unknown) => assert.throws(() => validateSheetsEvidence(value), /^Error: EVIDENCE_INVALID$/);

describe("S01–S10 驗收證據格式（不執行產品或外部服務）", () => {
  it("十個案例初始都是未測，準備時間不會冒充測試時間", () => {
    const report = template();
    assert.equal(report.records.length, 10);
    assert.ok(report.records.every((row) => row.result === "not_run" && row.executedAt === null));
    assert.deepEqual(report.records.map((row) => row.id), Array.from({ length: 10 }, (_, i) => `S${String(i + 1).padStart(2, "0")}`));
  });
  it("離線通過仍標示 offline，不轉成 controlled_e2e", () => {
    const report = prepareSheetsEvidence(COMMIT, "offline", TIME);
    const row = report.records[0];
    Object.assign(row, { result: "pass", operator: "SU", identity: "ANON", executedAt: TIME, evidenceRefs: ["S01-LOG-01"] });
    for (const check of Object.keys(row.checks)) row.checks[check] = true;
    assert.equal(validateSheetsEvidence(report).mode, "offline");
  });
  it("空白模板不能直接改為 pass；缺少觀察或證據也不能通過", () => {
    const report = template(); report.records[0].result = "pass"; invalid(report);
    Object.assign(report.records[0], { operator: "SU", identity: "ANON", executedAt: TIME, evidenceRefs: ["S01-LOG-01"] });
    invalid(report);
  });
  it("阻擋可以記錄為 unmerged，不冒充已執行", () => {
    const report = template(); Object.assign(report.records[0], { result: "blocked", blockedBy: "unmerged" });
    assert.equal(validateSheetsEvidence(report).records[0].executedAt, null);
  });
  it("不接受 raw response、token 或未知欄位，錯誤不回顯內容", () => {
    const report = template(); Object.assign(report.records[0], { accessToken: "offline-private-placeholder", response: "private@example.invalid" });
    invalid(report);
    assert.doesNotThrow(() => validateSheetsEvidence(template()));
  });
  it("不接受真實 Email、網址或任意識別碼充當身分及證據參照", () => {
    for (const patch of [{ operator: "person@example.invalid" }, { evidenceRefs: ["https://example.invalid/private?token=offline"] },
      { checks: { raw: "private-data" } }]) {
      const report = template(); Object.assign(report.records[0], patch); invalid(report);
    }
  });
  it("拒絕重複案例、無效 SHA 與遺漏欄位", () => {
    const report = template(); report.records[1].id = "S01"; invalid(report);
    const badCommit = { ...template(), commit: "offline-not-a-sha" }; invalid(badCommit);
    const missing = { ...template() } as Partial<ReturnType<typeof template>>; delete missing.timeZone; invalid(missing);
  });
  it("回傳獨立副本；呼叫端後續增添敏感欄位不污染已驗證輸出", () => {
    const input = template(); const output = validateSheetsEvidence(input);
    Object.assign(input.records[0], { secret: "offline-private-placeholder" });
    assert.equal(JSON.stringify(output).includes("offline-private-placeholder"), false);
  });
  it("失敗須有觀察、遮蔽證據與 Issue 編號，保留 fail 不自動改為 pass", () => {
    const report = template(); const row = report.records[0];
    Object.assign(row, { result: "fail", operator: "SU", identity: "ANON", executedAt: TIME, evidenceRefs: ["S01-LOG-01"] });
    row.checks.access_denied = false;
    invalid(report);
    row.issueNumber = 1;
    assert.equal(validateSheetsEvidence(report).records[0].result, "fail");
  });
  it("不接受以 toString 偽裝固定代號的物件", () => {
    const report = template();
    Object.assign(report, { mode: { toString: () => "offline", private: "offline-private-placeholder" } });
    invalid(report);
  });
});
