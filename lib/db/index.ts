// 系統運作資料的資料庫連線（Neon Postgres，D-021、D-026）。只能在伺服器端 import。
// 社團業務資料（廠商、活動、往來紀錄）不在這裡，那些存在社團自己的 Google Drive（D-013）。
//
// 整個系統共用一個連線池：Better Auth（lib/auth.ts）和我們自己的表都從 getDb() 拿。
// 用函式延後建立：還沒設定 DATABASE_URL 時，網站仍要能 build 和開啟。

import { countQuery } from "./query-meter.ts";
import { Kysely, PostgresDialect, type ColumnType, type Generated } from "kysely";
import pg from "pg";

import type { MemberRole } from "../members.ts";

type Env = Record<string, string | undefined>;

/** 有預設值、新增時可以不填的時間欄位 */
type CreatedAt = ColumnType<Date, Date | undefined, Date>;

/**
 * 我們自己的表，結構定義在 lib/db/migrations.ts。
 * Better Auth 的表（user、session、account、verification）由 Better Auth 自己管理，不列在這裡。
 */
export interface Database {
  club: {
    id: Generated<string>;
    name: string;
    /** 社團 Drive 裡的資料庫試算表；還沒建立前是 null */
    spreadsheet_id: string | null;
    created_at: CreatedAt;
    /** D-034：開放所有組員自己審核並寄信（預設關） */
    members_can_send: Generated<boolean>;
    /** 系統在社團雲端硬碟建的「最強一人公關部」資料夾 */
    drive_folder_id: string | null;
    /** 選了「沒有舊資料，略過」匯入的時間；null＝沒有略過（migration 2026-12-16-102） */
    import_skipped_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  };
  club_member: {
    id: Generated<string>;
    club_id: string;
    /** 一律小寫；整張表唯一（一人只屬於一個社團） */
    email: string;
    role: MemberRole;
    invited_by_email: string | null;
    created_at: CreatedAt;
  };
  club_connection: {
    /** 主鍵：一個社團一列 */
    club_id: string;
    /** 一律小寫；一個社團 Google 帳號只能連一個社團 */
    google_email: string;
    /** lib/crypto 加密後的字串，不是明文；授權失效時為 null（見 connectionState） */
    encrypted_refresh_token: string | null;
    scope: string;
    connected_by_user_id: string;
    connected_by_email: string;
    connected_at: CreatedAt;
    /** 最後一次成功換到 access token；還沒換過是 null */
    last_refreshed_at: Date | null;
    /** 發現授權失效的時間；null 代表目前有效 */
    revoked_at: Date | null;
  };
  /** 建表作業紀錄（lib/provisioning/store.ts）；同一社團只能有一筆還沒解除的作業 */
  spreadsheet_provisioning: {
    /** 作業編號（operationId） */
    id: Generated<string>;
    club_id: string;
    status: Generated<ProvisioningStatus>;
    /** Google 給的 ID，可能是半成品；不等於 club.spreadsheet_id */
    spreadsheet_id: string | null;
    stage: "create" | "initialize" | "save" | null;
    review_reason: string | null;
    requested_by: string;
    created_at: CreatedAt;
    updated_at: CreatedAt;
    completed_at: Date | null;
    resolution: "bound" | "released" | null;
    resolution_evidence: ProvisioningEvidence | null;
    resolution_note: string | null;
    resolved_by: string | null;
    resolved_at: Date | null;
  };
  /** 匯入舊資料的批次紀錄（lib/import）；同一社團同時只能有一批寫入中或等核對 */
  user_profile: {
    user_id: string;
    display_name: string;
    title: string | null;
    cohort: string | null;
    onboarding_completed_at: Date | null;
    created_at: CreatedAt;
    updated_at: CreatedAt;
  };
  /** 一封信一列（D-032 暫定）；vendor_id、activity_id 是社團試算表上的 ID */
  mail_draft: {
    id: Generated<string>;
    club_id: string;
    vendor_id: string;
    activity_id: string;
    current_revision: number;
    /** 目前有效的核准；跟 approved_digest 同時有值或同時為 null */
    approved_revision: number | null;
    approved_digest: string | null;
    created_by: string;
    created_at: CreatedAt;
    updated_at: CreatedAt;
  };
  /** 每一版一列，存了就不能改 */
  mail_draft_revision: {
    draft_id: string;
    club_id: string;
    revision: number;
    /** lib/mail-storage 的 serializeDraftVersion 產生的原文，必須原樣保存 */
    content: string;
    digest: string;
    created_by: string;
    created_at: CreatedAt;
  };
  /** 每個審核動作一列，只新增、不修改 */
  mail_review_event: {
    id: Generated<string>;
    draft_id: string;
    revision: number;
    /** 草稿版本的指紋 */
    digest: string;
    action: MailReviewAction;
    /** 只有系統自動失效時是 null */
    actor: string | null;
    note: string | null;
    created_at: CreatedAt;
  };
  /** 每按一次寄出一列 */
  mail_send_attempt: {
    id: Generated<string>;
    club_id: string;
    draft_id: string;
    revision: number;
    digest: string;
    status: Generated<MailSendStatus>;
    message_id_header: string;
    gmail_message_id: string | null;
    /** 只能放固定代碼與固定說明，不能放 token 或信件全文 */
    error_code: string | null;
    error_summary: string | null;
    requested_by: string;
    started_at: CreatedAt;
    finished_at: Date | null;
    resolution: MailSendResolution | null;
    resolved_by: string | null;
    resolved_at: Date | null;
    /** 009：同社團唯一；前端每按一次寄出產生一個 */
    request_id: Generated<string>;
    /**
     * 009：算每日額度用的台灣日期（登記當天）。pg 會把 date 轉成本機時區的 Date，
     * 所以讀取時一律用 sql`quota_date::text` 拿 YYYY-MM-DD 字串
     */
    quota_date: ColumnType<string, string | undefined, never>;
    /** 009：每次修改 +1（trigger 強制），條件式更新用 */
    version: Generated<number>;
    execution_id: string | null;
    execution_version: number | null;
    dispatch_taken_at: Date | null;
    http_started_at: Date | null;
    /** 010：交易 A 綁定的①②資料版本（之前登記的列是 null） */
    vendor_revision: string | null;
    reference_revision: string | null;
    updated_at: CreatedAt;
  };
  /** 010：④回寫工作（Outbox），寄出成功時與 sent 同一個交易新增 */
  mail_writeback_job: {
    id: Generated<string>;
    club_id: string;
    attempt_id: string;
    mail_id: string;
    spreadsheet_id: string | null;
    status: Generated<"pending" | "complete" | "needs_review">;
    version: Generated<number>;
    claim_id: string | null;
    lease_until: Date | null;
    append_started_at: Date | null;
    row_sha256: string | null;
    last_code: string | null;
    created_at: CreatedAt;
    updated_at: CreatedAt;
  };
  /** 010：人工確認之後才收到的 Gmail 成功（只新增） */
  mail_send_conflict: {
    id: Generated<string>;
    attempt_id: string;
    execution_id: string;
    gmail_message_id: string;
    code: string;
    created_at: CreatedAt;
  };
  import_batch: {
    id: Generated<string>;
    club_id: string;
    /** 例如 IMP-20261204-153000 */
    batch_id: string;
    spreadsheet_id: string;
    status: Generated<ImportBatchStatus>;
    /** 最後確認寫好的一步 */
    step: Generated<ImportBatchStep>;
    row_count: number;
    review_reason: string | null;
    requested_by: string;
    created_at: CreatedAt;
    updated_at: CreatedAt;
    completed_at: Date | null;
    resolution_note: string | null;
    resolved_by: string | null;
    resolved_at: Date | null;
    /** upload 上傳新檔案／staging 從舊資料封存區補寫（migration 011） */
    kind: Generated<ImportBatchKind>;
    /** 每個來源的欄位對應（SourceMap[]，只有欄位名稱）；補寫可以沒有 */
    column_mapping: unknown | null;
    /** 來自哪些檔案（只有檔名，不存內容）；舊批次是 null（migration 2026-12-16-101） */
    source_name: ColumnType<string | null, string | null | undefined, string | null>;
    /** 完成時的結果數字（ImportResultCounts）；舊批次、沒完成是 null */
    result_counts: ColumnType<unknown | null, string | null | undefined, string | null>;
  };
  /** B 線 M7：分配廠商（以活動為單位，(club_id, event_id, vendor_id) 唯一）；ID 是社團試算表上的 ID */
  vendor_assignment: {
    club_id: string;
    event_id: string;
    vendor_id: string;
    /** 一律小寫 */
    assignee_email: string;
    assigned_by: string;
    assigned_at: CreatedAt;
  };
}

export type ImportBatchKind = "upload" | "staging";
export type ImportBatchStatus = "in_progress" | "needs_review" | "completed" | "released";
export type ImportBatchStep = "reserved" | "events" | "vendors_create" | "vendors_update" | "records" | "staging";

export type ProvisioningStatus = "in_progress" | "needs_review" | "completed" | "released";
export type ProvisioningEvidence = "file_complete" | "file_deleted" | "not_found_after_wait";

export type MailReviewAction = "submit" | "approve" | "reject" | "invalidate";
export type MailSendStatus = "sending" | "sent" | "failed" | "unknown";
export type MailSendResolution = "confirmed_sent" | "confirmed_not_sent";

export type ConnectionState = "active" | "revoked" | "invalid";

/**
 * 社團連接目前的狀態，跟資料庫檢查 club_connection_token_state 同一套規則：
 * 有 token、沒有撤銷時間＝有效；沒有 token、有撤銷時間＝失效；其他組合不合法。
 * 程式要用 token 前先看這裡，資料庫則保證不會存進不合法的組合。
 */
export function connectionState(row: {
  encrypted_refresh_token: string | null;
  revoked_at: Date | null;
}): ConnectionState {
  const token = row.encrypted_refresh_token;
  if (token === "") return "invalid";
  const hasToken = token !== null;
  const revoked = row.revoked_at !== null;
  if (hasToken && !revoked) return "active";
  if (!hasToken && revoked) return "revoked";
  return "invalid";
}

export function isDatabaseConfigured(env: Env = process.env): boolean {
  return Boolean(env.DATABASE_URL?.trim());
}

/** 建立連線池。pg 在第一次查詢時才真的連線，所以建立本身不會連到資料庫。 */
export function createDb(connectionString: string): Kysely<Database> {
  const pool = new pg.Pool({
    connectionString,
    // Vercel 的每個 serverless function 各自有連線池，數量要小，避免佔滿 Neon 的連線數
    max: 5,
    idleTimeoutMillis: 10_000,
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    // 開發模式：計算每個 request 權限檢查用了幾次查詢（lib/db/query-meter.ts）；不記錄 SQL 內容或參數
    log: process.env.NODE_ENV === "production" ? undefined : (event) => { if (event.level === "query") countQuery(); },
  });
}

let db: Kysely<Database> | undefined;

export function getDb(): Kysely<Database> {
  if (!isDatabaseConfigured()) {
    // 錯誤訊息只說缺什麼，不包含任何連線資訊
    throw new Error("資料庫還沒設定（缺 DATABASE_URL）");
  }
  db ??= createDb(process.env.DATABASE_URL as string);
  return db;
}
