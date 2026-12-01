// 僅供 Node 離線整合測試組合既有核心；不得由 app、正式 adapter 或公開入口匯入。
import {
  approveReview, reconcileReview, submitForReview,
  type MailReview, type ReviewActor, type ReviewDraft,
} from "../../../mail-review/index.ts";
import { checkPreSend, type PreSendInput } from "../../../pre-send/index.ts";
import { evaluateDailyQuota, type MailRecord } from "../../../rules/index.ts";
import { evaluateSendGuards, type SendGuardActor, type SendGuardBinding, type SendGuardVendor } from "../../guards.ts";

export interface OfflineFlowActor extends ReviewActor, SendGuardActor {}

export interface OfflineMailContext {
  readonly draft: ReviewDraft;
  readonly review: MailReview | null;
  readonly vendor: SendGuardVendor | null;
  readonly preSend: Omit<PreSendInput, "draft">;
  /** 模擬 loader 須提供同社團完整歷史；型別本身無法證明來源或完整性。 */
  readonly history: readonly MailRecord[];
}

export type SimulationOutcome = "simulated_success" | "simulated_failure" | "unknown";
export interface SimulationBinding extends SendGuardBinding {
  readonly referenceRevision: string;
}
export interface SimulationRecord {
  readonly scope: "offline_simulation_only";
  readonly attemptId: string;
  readonly binding: SimulationBinding;
  readonly outcome: SimulationOutcome;
  readonly at: string;
}

export interface OfflineFlowDependencies {
  /** 測試注入的身分來源，不從 request 中讀 actor／權限。這不是正式 Session 驗證。 */
  getActor(): Promise<OfflineFlowActor | null>;
  loadContext(clubId: string, draftId: string): Promise<OfflineMailContext | null>;
  saveReview(clubId: string, draftId: string, review: MailReview): Promise<void>;
  /** 測試 store 先保留未決作業；null 表示已有作業，不提供釋放或重試入口。 */
  claimSimulation(binding: SimulationBinding): Promise<string | null>;
  simulateSend(message: ReviewDraft): Promise<SimulationOutcome>;
  recordSimulation(record: SimulationRecord): Promise<void>;
  now(): string;
}

interface Blocked {
  readonly scope: "offline_simulation_only";
  readonly status: "blocked";
  readonly reason: string;
}
const scope = "offline_simulation_only" as const;
const blocked = (reason: string): Blocked => ({ scope, status: "blocked", reason });
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
type Capability = "canSubmitForReview" | "canApprove" | "canSend";
type Loaded = { ok: true; actor: OfflineFlowActor; mail: OfflineMailContext } | { ok: false; result: Blocked };

/**
 * 只組合既有核心與測試依賴，不新增核准、角色、寄送例外或正式狀態規則。
 * 各操作只採 request.draftId；核准、權限、基準及證據一律由注入的模擬來源取得。
 */
export function createOfflineFlow(deps: OfflineFlowDependencies) {
  async function load(request: unknown, capability: Capability): Promise<Loaded> {
    if (typeof request !== "object" || request === null ||
      !text((request as { draftId?: unknown }).draftId)) {
      return { ok: false, result: blocked("invalid_request") };
    }
    const draftId = (request as { draftId: string }).draftId;
    try {
      const actor = await deps.getActor();
      if (!actor || !text(actor.id) || !text(actor.clubId) || actor[capability] !== true) {
        return { ok: false, result: blocked("access_denied") };
      }
      const mail = await deps.loadContext(actor.clubId, draftId);
      if (!mail) return { ok: false, result: blocked("not_found") };
      if (!mail.draft || mail.draft.id !== draftId || mail.draft.clubId !== actor.clubId) {
        return { ok: false, result: blocked("scope_mismatch") };
      }
      return { ok: true, actor, mail };
    } catch {
      return { ok: false, result: blocked("load_unavailable") };
    }
  }

  async function reviewAction(action: "submit" | "approve", request: unknown) {
    const loaded = await load(request, action === "submit" ? "canSubmitForReview" : "canApprove");
    if (!loaded.ok) return loaded.result;
    const { actor, mail } = loaded;
    try {
      const at = deps.now();
      const result = action === "submit"
        ? submitForReview(mail.draft, actor, at)
        : mail.review === null ? null : approveReview(mail.review, mail.draft, actor, at);
      if (!result) return blocked("review_missing");
      if (!result.ok) return blocked(`review.${result.code}`);
      await deps.saveReview(actor.clubId, mail.draft.id, result.review);
      return { scope, status: "review_saved" as const, reviewStatus: result.review.status };
    } catch {
      return blocked("review_save_unconfirmed");
    }
  }

  async function simulate(request: unknown) {
    const loaded = await load(request, "canSend");
    if (!loaded.ok) return loaded.result;
    const { actor, mail } = loaded;
    try {
      const at = deps.now();
      let review = mail.review;
      if (review !== null) {
        const reconciled = reconcileReview(review, mail.draft);
        if (!reconciled.ok) return blocked(`review.${reconciled.code}`);
        if (reconciled.review.status === "invalidated" && review.status !== "invalidated") {
          await deps.saveReview(actor.clubId, mail.draft.id, reconciled.review);
        }
        review = reconciled.review;
      }
      const preSend = checkPreSend({ ...mail.preSend, draft: mail.draft });
      if (preSend.status !== "pass") return blocked("pre_send");
      const guards = evaluateSendGuards({ actor, draft: mail.draft, review, vendor: mail.vendor });
      if (guards.status !== "guards_passed") return blocked("guards");
      if (review?.status !== "approved" || !text(preSend.referenceRevision)) return blocked("review_missing");
      const quota = evaluateDailyQuota({ clubId: actor.clubId, mails: mail.history, now: at });
      if (quota.shouldPause) return blocked("quota");
      const binding = Object.freeze({ ...guards.binding, referenceRevision: preSend.referenceRevision });
      const attemptId = await deps.claimSimulation(binding);
      if (!text(attemptId)) return blocked("attempt_unavailable");

      let outcome: SimulationOutcome = "unknown";
      try {
        // 使用 reconcileReview 產生的凍結核准快照，避免改送另一份未核准的封包。
        const reported = await deps.simulateSend(review.snapshot);
        if (["simulated_success", "simulated_failure", "unknown"].includes(reported)) outcome = reported;
      } catch { /* 不記錄原始例外，不重試；保留未知結果。 */ }
      let recorded = false;
      try {
        await deps.recordSimulation(Object.freeze({ scope, attemptId, binding, outcome, at }));
        recorded = true;
      } catch { /* 未決作業仍須保留；不因記錄失敗再呼叫寄送器。 */ }
      return { scope, status: "simulated" as const, outcome, recorded };
    } catch {
      return blocked("dependency_or_check_failed");
    }
  }

  return {
    submit: (request: unknown) => reviewAction("submit", request),
    approve: (request: unknown) => reviewAction("approve", request),
    simulate,
  };
}
