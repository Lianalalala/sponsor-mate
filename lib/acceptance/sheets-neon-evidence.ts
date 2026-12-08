// 驗收紀錄工具：不驗證產品行為、不連服務、不讀環境變數。
export const SHEETS_ACCEPTANCE_CHECKS = {
  S01: ["access_denied", "no_business_writes", "safe_output"],
  S02: ["lead_only", "no_google_create"],
  S03: ["one_reservation", "five_sheets_initialized", "binding_matches_operation"],
  S04: ["binding_unchanged", "no_new_google_file"],
  S05: ["one_winner", "one_persisted_operation", "no_duplicate_file"],
  S06: ["known_id_and_stage_preserved", "pending_or_exactly_reconciled", "no_recreate"],
  S07: ["unresolved_persisted", "no_automatic_retry_or_release", "human_review_required"],
  S08: ["trusted_membership_only", "club_isolation", "forged_input_blocked"],
  S09: ["safe_fixed_error", "no_new_sheet_or_business_write", "no_credential_leak"],
  S10: ["five_headers_match", "status_only_response", "no_data_or_credentials"],
} as const;

export type AcceptanceCaseId = keyof typeof SHEETS_ACCEPTANCE_CHECKS;
export type EvidenceMode = "offline" | "neon_dev" | "controlled_e2e";
type Result = "not_run" | "pass" | "fail" | "blocked";
type Operator = "SU" | "LIANA";
type Identity = "ANON" | "A_LEAD" | "A_MEMBER" | "B_LEAD";
type Blocker = "not_authorized" | "unmerged" | "environment_missing" | "migration_pending" |
  "identity_missing" | "fault_injection_missing" | "recovery_undefined";

interface CaseEvidence {
  id: AcceptanceCaseId;
  result: Result;
  operator: Operator | null;
  identity: Identity | null;
  executedAt: string | null;
  checks: Record<string, boolean | null>;
  evidenceRefs: string[];
  issueNumber: number | null;
  blockedBy: Blocker | null;
}

export interface SheetsEvidenceReport {
  schemaVersion: 1;
  scope: "S01-S10";
  mode: EvidenceMode;
  commit: string;
  timeZone: "Asia/Taipei";
  preparedAt: string;
  records: CaseEvidence[];
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error("EVIDENCE_INVALID");
}

function object(value: unknown): asserts value is Record<string, unknown> {
  requireValid(typeof value === "object" && value !== null && !Array.isArray(value));
}

function keys(value: Record<string, unknown>, expected: readonly string[]) {
  requireValid(Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key)));
}

function isoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|\+08:00)$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

/** 僅產生「未測」模板；準備時間不是執行時間，不能當作 E2E 證據。 */
export function prepareSheetsEvidence(commit: string, mode: EvidenceMode, preparedAt: string): SheetsEvidenceReport {
  return validateSheetsEvidence({
    schemaVersion: 1, scope: "S01-S10", mode, commit, timeZone: "Asia/Taipei", preparedAt,
    records: Object.entries(SHEETS_ACCEPTANCE_CHECKS).map(([id, checks]) => ({
      id, result: "not_run", operator: null, identity: null, executedAt: null,
      checks: Object.fromEntries(checks.map((check) => [check, null])),
      evidenceRefs: [], issueNumber: null, blockedBy: null,
    })),
  });
}

/**
 * 只接受白名單欄位／代號／布林值。拒絕原始 HTTP、SQL 列、Email、token、任意文字或網址。
 * 這只檢查紀錄格式與完整性；人工填 pass 不代表工具見證了實際測試。
 */
export function validateSheetsEvidence(input: unknown): SheetsEvidenceReport {
  object(input);
  keys(input, ["schemaVersion", "scope", "mode", "commit", "timeZone", "preparedAt", "records"]);
  requireValid(input.schemaVersion === 1 && input.scope === "S01-S10" && input.timeZone === "Asia/Taipei");
  requireValid(typeof input.mode === "string" && ["offline", "neon_dev", "controlled_e2e"].includes(input.mode));
  requireValid(typeof input.commit === "string" && /^[0-9a-f]{40}$/.test(input.commit));
  requireValid(isoDate(input.preparedAt));
  requireValid(Array.isArray(input.records) && input.records.length === 10);
  const expectedIds = Object.keys(SHEETS_ACCEPTANCE_CHECKS) as AcceptanceCaseId[];
  for (const [index, record] of input.records.entries()) {
    object(record);
    keys(record, ["id", "result", "operator", "identity", "executedAt", "checks", "evidenceRefs", "issueNumber", "blockedBy"]);
    const id = expectedIds[index];
    requireValid(record.id === id);
    requireValid(typeof record.result === "string" && ["not_run", "pass", "fail", "blocked"].includes(record.result));
    requireValid(record.operator === null || record.operator === "SU" || record.operator === "LIANA");
    requireValid(record.identity === null || (typeof record.identity === "string" && ["ANON", "A_LEAD", "A_MEMBER", "B_LEAD"].includes(record.identity)));
    requireValid(record.executedAt === null || isoDate(record.executedAt));
    object(record.checks);
    keys(record.checks, SHEETS_ACCEPTANCE_CHECKS[id]);
    const observations = Object.values(record.checks);
    requireValid(observations.every((value) => value === null || typeof value === "boolean"));
    requireValid(Array.isArray(record.evidenceRefs) && record.evidenceRefs.length <= 20 &&
      record.evidenceRefs.every((ref) => typeof ref === "string" && new RegExp(`^${id}-(SCREEN|LOG|DB)-[0-9]{2}$`).test(ref)));
    requireValid(record.issueNumber === null || (Number.isSafeInteger(record.issueNumber) &&
      (record.issueNumber as number) > 0 && (record.issueNumber as number) <= 999999999));
    requireValid(record.blockedBy === null || (typeof record.blockedBy === "string" && ["not_authorized", "unmerged", "environment_missing", "migration_pending",
      "identity_missing", "fault_injection_missing", "recovery_undefined"].includes(record.blockedBy)));
    if (record.result === "not_run") {
      requireValid(record.operator === null && record.identity === null && record.executedAt === null &&
        observations.every((value) => value === null) && record.evidenceRefs.length === 0 &&
        record.issueNumber === null && record.blockedBy === null);
    } else if (record.result === "blocked") {
      requireValid(record.blockedBy !== null);
    } else {
      requireValid(record.operator !== null && record.identity !== null && record.executedAt !== null &&
        record.evidenceRefs.length > 0 && record.blockedBy === null);
      requireValid(record.result === "pass" ? observations.every((value) => value === true) : observations.includes(false));
      if (record.result === "fail") requireValid(record.issueNumber !== null);
    }
  }
  // 產出獨立的純 JSON，避免把呼叫端物件或額外屬性帶進後續報告。
  return JSON.parse(JSON.stringify(input)) as SheetsEvidenceReport;
}
