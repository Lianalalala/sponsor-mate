// 我們自己的表（D-020、D-021、D-027）。Better Auth 的表由 Better Auth 自己建，不在這裡。
//
// 規則：已經在任何資料庫（dev 或正式）執行過的 migration 不能再改，
// 要改結構就在下面新增一個 migration（名稱依日期排序）。

import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const migrations: Record<string, Migration> = {
  "2026-11-20-001-club-tables": {
    async up(db: Kysely<unknown>) {
      // 社團：一個社團一列
      await db.schema
        .createTable("club")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("name", "text", (col) => col.notNull())
        // 社團 Drive 裡那份資料庫試算表（D-013）；還沒建立前是空的。
        // 放在 club 而不是 club_connection：試算表屬於社團，授權過期、撤銷或重新連接都不能讓系統忘記它在哪。
        // 唯一：兩個社團不能指向同一份試算表，避免資料互相看到
        .addColumn("spreadsheet_id", "text", (col) => col.unique())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        // 跟 lib/sheets/transport.ts 的檢查一致：Google 試算表 ID 只有英數字、底線、連字號
        .addCheckConstraint("club_spreadsheet_id_format", sql`spreadsheet_id ~ '^[A-Za-z0-9_-]+$'`)
        .execute();

      // 成員名單：email、角色、社團（D-020）
      await db.schema
        .createTable("club_member")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("club_id", "uuid", (col) => col.notNull().references("club.id").onDelete("cascade"))
        // 一個人只能屬於一個社團（11/20 決定，MVP 限定）：email 在整張表只能出現一次
        .addColumn("email", "text", (col) => col.notNull().unique())
        .addColumn("role", "text", (col) => col.notNull())
        // 誰把他加進來的（個人帳號 email）；完成連接成為公關長、或從環境變數匯入的人留空
        .addColumn("invited_by_email", "text")
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        // email 一律存小寫，比對時才不會因為大小寫不同而漏掉
        .addCheckConstraint("club_member_email_lowercase", sql`email = lower(email)`)
        .addCheckConstraint("club_member_role_valid", sql`role in ('pr_lead', 'member')`)
        .execute();

      // 社團連接：一個社團一列（club_id 是主鍵），存社團 Google 帳號的授權（D-027）
      await db.schema
        .createTable("club_connection")
        .addColumn("club_id", "uuid", (col) => col.primaryKey().references("club.id").onDelete("cascade"))
        // 同一個社團 Google 帳號只能連到一個社團
        .addColumn("google_email", "text", (col) => col.notNull().unique())
        // AES-256-GCM 加密後的 refresh token（lib/crypto），絕不存明文。
        // 授權失效時清掉（設為空），沒用的 token 不留在資料庫（11/20 決定）
        .addColumn("encrypted_refresh_token", "text")
        // Google 實際給的權限，例如 gmail.send、drive.file
        .addColumn("scope", "text", (col) => col.notNull())
        // 完成連接的人（個人帳號）。不設外鍵：就算那個人之後被移除，連接紀錄仍要保留
        .addColumn("connected_by_user_id", "text", (col) => col.notNull())
        .addColumn("connected_by_email", "text", (col) => col.notNull())
        .addColumn("connected_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        // 最後一次成功用 refresh token 換到 access token 的時間；還沒換過是空的。
        // 測試模式下授權約 7 天失效（D-004），用來提醒公關長重新連接
        .addColumn("last_refreshed_at", "timestamptz")
        // 發現授權已失效（Google 回 invalid_grant、或社團在 Google 帳號撤銷）的時間；空的代表目前有效
        .addColumn("revoked_at", "timestamptz")
        .addCheckConstraint("club_connection_google_email_lowercase", sql`google_email = lower(google_email)`)
        // 只允許兩種狀態，其他組合資料庫直接拒絕：
        //   有效：有 token（不能是空字串）、沒有撤銷時間
        //   失效：沒有 token、有撤銷時間
        .addCheckConstraint(
          "club_connection_token_state",
          sql`(encrypted_refresh_token is not null and encrypted_refresh_token <> '' and revoked_at is null) or (encrypted_refresh_token is null and revoked_at is not null)`,
        )
        .execute();
    },

    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("club_connection").execute();
      await db.schema.dropTable("club_member").execute();
      await db.schema.dropTable("club").execute();
    },
  },  // 建表作業紀錄：避免同一個社團建出兩份試算表，出錯時留著等人核對（12/4 設計，蘇同意）
  "2026-12-04-002-spreadsheet-provisioning": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("spreadsheet_provisioning")
        // 作業編號（蘇的 operationId）
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("club_id", "uuid", (col) => col.notNull().references("club.id").onDelete("cascade"))
        // in_progress 建表中／needs_review 等人核對／completed 完成／released 核對後解除，可以重來
        .addColumn("status", "text", (col) => col.notNull().defaultTo("in_progress"))
        // Google 給的試算表 ID；還不知道時是空的。可能是半成品，不等於 club.spreadsheet_id
        .addColumn("spreadsheet_id", "text", (col) => col.unique())
        // 拿到 ID 時做到哪一步：create／initialize／save（save＝已建好、初始化完成）
        .addColumn("stage", "text")
        // 為什麼要人核對；只存蘇的固定代碼
        .addColumn("review_reason", "text")
        // 發起的人（Better Auth user id）。不設外鍵：人被移除後紀錄仍要保留
        .addColumn("requested_by", "text", (col) => col.notNull())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("completed_at", "timestamptz")
        // 人工核對的結果：bound＝確認後使用這一份；released＝確認後解除
        .addColumn("resolution", "text")
        // 核對的依據：file_complete 檔案完整／file_deleted 已刪掉半成品／not_found_after_wait 等過仍查不到
        .addColumn("resolution_evidence", "text")
        .addColumn("resolution_note", "text")
        .addColumn("resolved_by", "text")
        .addColumn("resolved_at", "timestamptz")
        .addCheckConstraint(
          "spreadsheet_provisioning_status_valid",
          sql`status in ('in_progress', 'needs_review', 'completed', 'released')`,
        )
        // 跟 club.spreadsheet_id 的格式一致
        .addCheckConstraint("spreadsheet_provisioning_spreadsheet_id_format", sql`spreadsheet_id ~ '^[A-Za-z0-9_-]+$'`)
        .addCheckConstraint("spreadsheet_provisioning_stage_valid", sql`stage in ('create', 'initialize', 'save')`)
        // 有 ID 才有階段，有階段一定有 ID
        .addCheckConstraint("spreadsheet_provisioning_stage_with_id", sql`(spreadsheet_id is null) = (stage is null)`)
        .addCheckConstraint("spreadsheet_provisioning_reason_format", sql`review_reason ~ '^[a-z_]{1,64}$'`)
        .addCheckConstraint(
          "spreadsheet_provisioning_needs_review_has_reason",
          sql`status <> 'needs_review' or review_reason is not null`,
        )
        .addCheckConstraint("spreadsheet_provisioning_requested_by_present", sql`btrim(requested_by) <> ''`)
        // 完成的一定是建好、初始化完成的那一份
        .addCheckConstraint(
          "spreadsheet_provisioning_completed_has_sheet",
          sql`(status = 'completed') = (completed_at is not null) and (status <> 'completed' or stage = 'save')`,
        )
        // 核對紀錄：結果、依據、說明、誰、何時，五個一起有或一起沒有
        .addCheckConstraint(
          "spreadsheet_provisioning_resolution_complete",
          sql`(resolution is null and resolution_evidence is null and resolution_note is null and resolved_by is null and resolved_at is null) or (resolution is not null and resolution_evidence is not null and btrim(resolution_note) <> '' and length(resolution_note) <= 500 and btrim(resolved_by) <> '' and resolved_at is not null)`,
        )
        // 解除一定要有核對紀錄；核對結果要跟依據對得上
        .addCheckConstraint(
          "spreadsheet_provisioning_resolution_matches",
          sql`(status = 'released') = coalesce(resolution = 'released', false) and (resolution is null or (resolution = 'bound' and status = 'completed' and resolution_evidence = 'file_complete') or (resolution = 'released' and resolution_evidence = 'file_deleted' and spreadsheet_id is not null) or (resolution = 'released' and resolution_evidence = 'not_found_after_wait' and spreadsheet_id is null))`,
        )
        .execute();

      // 同一個社團只能有一筆還沒解除的作業（completed 也算，所以建好後不會再建）
      await sql`create unique index spreadsheet_provisioning_one_active on spreadsheet_provisioning (club_id) where status <> 'released'`.execute(db);

      // 修改前的檢查：
      // - 社團、發起人、建立時間不能改；ID 一記下就不能換
      // - 狀態只能往前走；完成、解除後整列不能再改
      // - 標成完成時，club.spreadsheet_id 必須已經是同一份
      // - 從「建表中」直接人工處理，或判定「等過仍查不到」，都要建立滿 10 分鐘
      await sql`
create function spreadsheet_provisioning_guard_update() returns trigger language plpgsql as $$
begin
  if old.status in ('completed', 'released') then
    raise exception 'finished provisioning cannot change'
      using errcode = 'check_violation', constraint = 'spreadsheet_provisioning_finished';
  end if;
  if (new.id, new.club_id, new.requested_by, new.created_at) is distinct from (old.id, old.club_id, old.requested_by, old.created_at)
     or (old.spreadsheet_id is not null and new.spreadsheet_id is distinct from old.spreadsheet_id) then
    raise exception 'provisioning identity cannot change'
      using errcode = 'check_violation', constraint = 'spreadsheet_provisioning_identity_fixed';
  end if;
  if new.status <> old.status and not (
    (old.status = 'in_progress' and new.status in ('needs_review', 'completed', 'released')) or
    (old.status = 'needs_review' and new.status in ('completed', 'released'))
  ) then
    raise exception 'invalid provisioning status change'
      using errcode = 'check_violation', constraint = 'spreadsheet_provisioning_status_change';
  end if;
  if new.status = 'completed' and not exists (
    select 1 from club where id = new.club_id and spreadsheet_id = new.spreadsheet_id
  ) then
    raise exception 'club binding does not match'
      using errcode = 'check_violation', constraint = 'spreadsheet_provisioning_binding_matches';
  end if;
  if new.resolution is not null and (old.status = 'in_progress' or new.resolution_evidence = 'not_found_after_wait')
     and old.created_at > now() - interval '10 minutes' then
    raise exception 'too early to resolve'
      using errcode = 'check_violation', constraint = 'spreadsheet_provisioning_wait';
  end if;
  new.updated_at := now();
  return new;
end
$$`.execute(db);
      // 不能直接刪；刪社團時由外鍵連帶刪除（trigger 深度 2 以上）可以
      await sql`
create function spreadsheet_provisioning_reject_direct_delete() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() < 2 then
    raise exception 'provisioning rows cannot be deleted directly' using errcode = 'restrict_violation';
  end if;
  return old;
end
$$`.execute(db);
      await sql`create trigger spreadsheet_provisioning_guard before update on spreadsheet_provisioning for each row execute function spreadsheet_provisioning_guard_update()`.execute(db);
      await sql`create trigger spreadsheet_provisioning_no_delete before delete on spreadsheet_provisioning for each row execute function spreadsheet_provisioning_reject_direct_delete()`.execute(db);
      await sql`create trigger spreadsheet_provisioning_no_truncate before truncate on spreadsheet_provisioning for each statement execute function spreadsheet_provisioning_reject_direct_delete()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("spreadsheet_provisioning").execute();
      await sql`drop function spreadsheet_provisioning_guard_update()`.execute(db);
      await sql`drop function spreadsheet_provisioning_reject_direct_delete()`.execute(db);
    },
  },  // 修正 002 的兩個漏洞（12/4 db:check 發現）：
  // 1. 核對紀錄缺說明或處理人時，check 遇到 null 會放行，改成缺了就拒絕
  // 2. 直接新增一筆「已完成」的作業，可以沒有試算表、也不檢查社團綁定
  "2026-12-04-003-spreadsheet-provisioning-fix": {
    async up(db: Kysely<unknown>) {
      await sql`alter table spreadsheet_provisioning drop constraint spreadsheet_provisioning_resolution_complete`.execute(db);
      await sql`alter table spreadsheet_provisioning add constraint spreadsheet_provisioning_resolution_complete check ((resolution is null and resolution_evidence is null and resolution_note is null and resolved_by is null and resolved_at is null) or coalesce(resolution is not null and resolution_evidence is not null and btrim(resolution_note) <> '' and length(resolution_note) <= 500 and btrim(resolved_by) <> '' and resolved_at is not null, false))`.execute(db);
      await sql`alter table spreadsheet_provisioning drop constraint spreadsheet_provisioning_completed_has_sheet`.execute(db);
      await sql`alter table spreadsheet_provisioning add constraint spreadsheet_provisioning_completed_has_sheet check ((status = 'completed') = (completed_at is not null) and (status <> 'completed' or coalesce(stage = 'save', false)))`.execute(db);
      // 新增時也檢查：已完成的作業，社團必須已綁定同一份
      await sql`
create function spreadsheet_provisioning_guard_insert() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' and not exists (
    select 1 from club where id = new.club_id and spreadsheet_id = new.spreadsheet_id
  ) then
    raise exception 'club binding does not match'
      using errcode = 'check_violation', constraint = 'spreadsheet_provisioning_binding_matches';
  end if;
  return new;
end
$$`.execute(db);
      await sql`create trigger spreadsheet_provisioning_guard_insert before insert on spreadsheet_provisioning for each row execute function spreadsheet_provisioning_guard_insert()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await sql`drop trigger spreadsheet_provisioning_guard_insert on spreadsheet_provisioning`.execute(db);
      await sql`drop function spreadsheet_provisioning_guard_insert()`.execute(db);
      await sql`alter table spreadsheet_provisioning drop constraint spreadsheet_provisioning_completed_has_sheet`.execute(db);
      await sql`alter table spreadsheet_provisioning add constraint spreadsheet_provisioning_completed_has_sheet check ((status = 'completed') = (completed_at is not null) and (status <> 'completed' or stage = 'save'))`.execute(db);
      await sql`alter table spreadsheet_provisioning drop constraint spreadsheet_provisioning_resolution_complete`.execute(db);
      await sql`alter table spreadsheet_provisioning add constraint spreadsheet_provisioning_resolution_complete check ((resolution is null and resolution_evidence is null and resolution_note is null and resolved_by is null and resolved_at is null) or (resolution is not null and resolution_evidence is not null and btrim(resolution_note) <> '' and length(resolution_note) <= 500 and btrim(resolved_by) <> '' and resolved_at is not null))`.execute(db);
    },
  },
  // 匯入舊資料的批次紀錄（D-025，12/4 定案）：防止同一批寫兩次、同一社團同時寫兩批。
  // 寫入順序固定 ②活動 → ①新增廠商 → ①更新廠商 → ③往來紀錄 → ⑤留底，step 記最後確認寫好的一步，
  // 之後做「繼續寫入」時從這裡接。寫到一半或結果不明就標 needs_review，不自動重寫。
  "2026-12-04-004-import-batch": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("import_batch")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("club_id", "uuid", (col) => col.notNull().references("club.id").onDelete("cascade"))
        // 預覽頁產生的批次編號，例如 IMP-20261204-153000；也寫進①②③的「資料來源」和⑤的「匯入批次」
        .addColumn("batch_id", "text", (col) => col.notNull())
        // 寫進哪一份試算表（當時的 club.spreadsheet_id）
        .addColumn("spreadsheet_id", "text", (col) => col.notNull())
        // in_progress 寫入中／needs_review 等人核對／completed 完成／released 核對後解除，社團可以再匯入
        .addColumn("status", "text", (col) => col.notNull().defaultTo("in_progress"))
        // reserved 還沒寫／events ②／vendors_create ①新增／vendors_update ①更新／records ③／staging ⑤（全部完成）
        .addColumn("step", "text", (col) => col.notNull().defaultTo("reserved"))
        .addColumn("row_count", "integer", (col) => col.notNull())
        .addColumn("review_reason", "text")
        // 發起的人（Better Auth user id）。不設外鍵：人被移除後紀錄仍要保留
        .addColumn("requested_by", "text", (col) => col.notNull())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("completed_at", "timestamptz")
        // 開發者核對後解除：說明、誰、何時
        .addColumn("resolution_note", "text")
        .addColumn("resolved_by", "text")
        .addColumn("resolved_at", "timestamptz")
        .addUniqueConstraint("import_batch_club_batch_unique", ["club_id", "batch_id"])
        .addCheckConstraint("import_batch_batch_id_format", sql`batch_id ~ '^IMP-[0-9]{8}-[0-9]{6}$'`)
        .addCheckConstraint("import_batch_spreadsheet_id_format", sql`spreadsheet_id ~ '^[A-Za-z0-9_-]+$'`)
        .addCheckConstraint("import_batch_status_valid", sql`status in ('in_progress', 'needs_review', 'completed', 'released')`)
        .addCheckConstraint(
          "import_batch_step_valid",
          sql`step in ('reserved', 'events', 'vendors_create', 'vendors_update', 'records', 'staging')`,
        )
        // 一批最多 500 列（12/4 定案）
        .addCheckConstraint("import_batch_row_count_range", sql`row_count between 1 and 500`)
        .addCheckConstraint("import_batch_reason_format", sql`review_reason ~ '^[a-z_]{1,64}$'`)
        .addCheckConstraint("import_batch_needs_review_has_reason", sql`status <> 'needs_review' or review_reason is not null`)
        .addCheckConstraint("import_batch_requested_by_present", sql`btrim(requested_by) <> ''`)
        // 完成＝⑤也寫好了
        .addCheckConstraint(
          "import_batch_completed_all_written",
          sql`(status = 'completed') = (completed_at is not null) and (status <> 'completed' or step = 'staging')`,
        )
        // 解除一定要有說明、誰、何時；沒解除就三個都沒有
        .addCheckConstraint(
          "import_batch_resolution_complete",
          sql`(status = 'released') = (resolved_at is not null) and ((resolution_note is null and resolved_by is null and resolved_at is null) or coalesce(btrim(resolution_note) <> '' and length(resolution_note) <= 500 and btrim(resolved_by) <> '' and resolved_at is not null, false))`,
        )
        .execute();

      // 同一個社團同時只能有一批還沒結束（寫入中或等核對）
      await sql`create unique index import_batch_one_active on import_batch (club_id) where status in ('in_progress', 'needs_review')`.execute(db);

      // 新增時：一定從「寫入中、還沒寫」開始，而且要寫的是社團目前綁定的那一份試算表
      await sql`
create function import_batch_guard_insert() returns trigger language plpgsql as $$
begin
  if new.status <> 'in_progress' or new.step <> 'reserved' or new.completed_at is not null
     or new.review_reason is not null or new.resolved_at is not null then
    raise exception 'import batch must start in progress'
      using errcode = 'check_violation', constraint = 'import_batch_insert_state';
  end if;
  if not exists (select 1 from club where id = new.club_id and spreadsheet_id = new.spreadsheet_id) then
    raise exception 'club binding does not match'
      using errcode = 'check_violation', constraint = 'import_batch_binding_matches';
  end if;
  return new;
end
$$`.execute(db);

      // 修改前的檢查：
      // - 完成、解除後整列不能再改；社團、批次、試算表、列數、發起人、建立時間不能改
      // - 狀態：寫入中 → 等核對／完成／解除；等核對 → 解除
      // - 步驟只能往前，而且只有寫入中才能前進
      // - 從「寫入中」直接解除，要建立滿 10 分鐘（避免解除還在寫的批次）
      await sql`
create function import_batch_guard_update() returns trigger language plpgsql as $$
declare
  steps constant text[] := array['reserved', 'events', 'vendors_create', 'vendors_update', 'records', 'staging'];
begin
  if old.status in ('completed', 'released') then
    raise exception 'finished import batch cannot change'
      using errcode = 'check_violation', constraint = 'import_batch_finished';
  end if;
  if (new.id, new.club_id, new.batch_id, new.spreadsheet_id, new.row_count, new.requested_by, new.created_at)
     is distinct from (old.id, old.club_id, old.batch_id, old.spreadsheet_id, old.row_count, old.requested_by, old.created_at) then
    raise exception 'import batch identity cannot change'
      using errcode = 'check_violation', constraint = 'import_batch_identity_fixed';
  end if;
  if new.status <> old.status and not (
    (old.status = 'in_progress' and new.status in ('needs_review', 'completed', 'released')) or
    (old.status = 'needs_review' and new.status = 'released')
  ) then
    raise exception 'invalid import batch status change'
      using errcode = 'check_violation', constraint = 'import_batch_status_change';
  end if;
  if new.step <> old.step and (
    old.status <> 'in_progress' or array_position(steps, new.step) < array_position(steps, old.step)
  ) then
    raise exception 'import batch step cannot go back'
      using errcode = 'check_violation', constraint = 'import_batch_step_change';
  end if;
  if old.status = 'in_progress' and new.status = 'released' and old.created_at > now() - interval '10 minutes' then
    raise exception 'too early to release'
      using errcode = 'check_violation', constraint = 'import_batch_wait';
  end if;
  new.updated_at := now();
  return new;
end
$$`.execute(db);
      // 不能直接刪；刪社團時由外鍵連帶刪除（trigger 深度 2 以上）可以
      await sql`
create function import_batch_reject_direct_delete() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() < 2 then
    raise exception 'import batch rows cannot be deleted directly' using errcode = 'restrict_violation';
  end if;
  return old;
end
$$`.execute(db);
      await sql`create trigger import_batch_guard_insert before insert on import_batch for each row execute function import_batch_guard_insert()`.execute(db);
      await sql`create trigger import_batch_guard before update on import_batch for each row execute function import_batch_guard_update()`.execute(db);
      await sql`create trigger import_batch_no_delete before delete on import_batch for each row execute function import_batch_reject_direct_delete()`.execute(db);
      await sql`create trigger import_batch_no_truncate before truncate on import_batch for each statement execute function import_batch_reject_direct_delete()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("import_batch").execute();
      await sql`drop function import_batch_guard_insert()`.execute(db);
      await sql`drop function import_batch_guard_update()`.execute(db);
      await sql`drop function import_batch_reject_direct_delete()`.execute(db);
    },
  },
  // 個人資料與 onboarding 進度（12/11 Liana 定：名字必填，職稱、屆數選填）。
  // 一人一列，key 是 Better Auth 的 user id。不設外鍵到 Better Auth 的 user 表，那張表由 Better Auth 管理。
  "2026-12-11-005-user-profile": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("user_profile")
        .addColumn("user_id", "text", (col) => col.primaryKey())
        .addColumn("display_name", "text", (col) => col.notNull())
        .addColumn("title", "text")
        .addColumn("cohort", "text")
        // 公關長走完 onboarding（按「完成」或「稍後再邀請」）的時間；組員用不到
        .addColumn("onboarding_completed_at", "timestamptz")
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addCheckConstraint("user_profile_display_name_not_blank", sql`btrim(display_name) <> ''`)
        .execute();
    },

    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("user_profile").execute();
    },
  },
  // 組員權限總開關（D-034：公關長可以開放所有組員自己審核並寄信，預設關；個別組員設定之後再做）
  "2026-12-11-006-club-permissions": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("club")
        .addColumn("members_can_send", "boolean", (col) => col.notNull().defaultTo(false))
        .execute();
    },

    async down(db: Kysely<unknown>) {
      await db.schema.alterTable("club").dropColumn("members_can_send").execute();
    },
  },
  // 系統在社團雲端硬碟建的「最強一人公關部」資料夾（12/11）。活動的企劃書放在它底下；
  // 社團可以把這個資料夾拖到雲端硬碟的其他位置，系統仍存取得到（drive.file 權限跟著檔案走）
  "2026-12-11-007-club-drive-folder": {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("club").addColumn("drive_folder_id", "text").execute();
      await db.schema
        .alterTable("club")
        .addCheckConstraint("club_drive_folder_id_format", sql`drive_folder_id ~ '^[A-Za-z0-9_-]+$'`)
        .execute();
    },

    async down(db: Kysely<unknown>) {
      await db.schema.alterTable("club").dropColumn("drive_folder_id").execute();
    },
  },
  // 寄信模組四張表（D-032 暫定，12/4）：處理中的草稿全文、版本、審核事件存 Neon。
  "2026-12-11-008-mail-tables": {
    async up(db: Kysely<unknown>) {
      // 草稿：一封信一列
      await db.schema
        .createTable("mail_draft")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("club_id", "uuid", (col) => col.notNull().references("club.id").onDelete("cascade"))
        // 社團試算表上的 ID，不在 Neon，所以不設外鍵
        .addColumn("vendor_id", "text", (col) => col.notNull())
        .addColumn("activity_id", "text", (col) => col.notNull())
        .addColumn("current_revision", "integer", (col) => col.notNull())
        // 目前有效的核准；沒有核准時兩欄都是空的
        .addColumn("approved_revision", "integer")
        .addColumn("approved_digest", "text")
        // 操作人是 Better Auth 的 user id。不設外鍵：人被移除後紀錄仍要保留（下面各表相同）
        .addColumn("created_by", "text", (col) => col.notNull())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        // 讓其他表能用（草稿, 社團）一起參照，避免掛到別的社團
        .addUniqueConstraint("mail_draft_id_club_key", ["id", "club_id"])
        .addCheckConstraint("mail_draft_vendor_id_present", sql`btrim(vendor_id) <> ''`)
        .addCheckConstraint("mail_draft_activity_id_present", sql`btrim(activity_id) <> ''`)
        .addCheckConstraint("mail_draft_created_by_present", sql`btrim(created_by) <> ''`)
        .addCheckConstraint("mail_draft_current_revision_positive", sql`current_revision >= 1`)
        // 核准的版本和指紋：要嘛都空，要嘛都有值
        .addCheckConstraint(
          "mail_draft_approval_complete",
          sql`(approved_revision is null) = (approved_digest is null)`,
        )
        // 改了信（版本 +1）卻忘了清掉舊核准，資料庫會拒絕
        .addCheckConstraint(
          "mail_draft_approval_is_current",
          sql`approved_revision is null or approved_revision = current_revision`,
        )
        .execute();

      // 草稿版本：每一版一列，存了就不能改
      await db.schema
        .createTable("mail_draft_revision")
        .addColumn("draft_id", "uuid", (col) => col.notNull())
        .addColumn("club_id", "uuid", (col) => col.notNull())
        .addColumn("revision", "integer", (col) => col.notNull())
        // lib/mail-storage 的 serializeDraftVersion 產生的原文。
        // 用 text 不用 jsonb：jsonb 會重排欄位，讀出來就跟指紋對不上
        .addColumn("content", "text", (col) => col.notNull())
        .addColumn("digest", "text", (col) => col.notNull())
        .addColumn("created_by", "text", (col) => col.notNull())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addPrimaryKeyConstraint("mail_draft_revision_pkey", ["draft_id", "revision"])
        // 讓核准、審核事件、寄送能同時參照版本和指紋
        .addUniqueConstraint("mail_draft_revision_digest_key", ["draft_id", "revision", "digest"])
        .addForeignKeyConstraint(
          "mail_draft_revision_draft_fkey",
          ["draft_id", "club_id"],
          "mail_draft",
          ["id", "club_id"],
          (fk) => fk.onDelete("cascade"),
        )
        .addCheckConstraint("mail_draft_revision_positive", sql`revision >= 1`)
        .addCheckConstraint("mail_draft_revision_created_by_present", sql`btrim(created_by) <> ''`)
        .addCheckConstraint("mail_draft_revision_digest_format", sql`digest ~ '^[0-9a-f]{64}$'`)
        // 資料庫自己重算一次 SHA-256
        .addCheckConstraint(
          "mail_draft_revision_digest_matches",
          sql`digest = encode(sha256(convert_to(content, 'UTF8')), 'hex')`,
        )
        // 內容裡寫的格式、社團、草稿、版本要跟這一列相同。缺欄位會得到 null，
        // 而 check 遇到 null 會放行，所以用 coalesce 當成不符
        .addCheckConstraint(
          "mail_draft_revision_content_matches",
          sql`coalesce(content::json ->> 'schemaVersion' = '1' and content::json ->> 'kind' = 'draft_version' and content::json #>> '{draft,clubId}' = club_id::text and content::json #>> '{draft,id}' = draft_id::text and content::json #>> '{draft,revision}' = revision::text, false)`,
        )
        .execute();

      // 草稿和第一版互相參照，所以目前版本等交易結束才檢查
      await sql`alter table mail_draft add constraint mail_draft_current_revision_fkey foreign key (id, current_revision) references mail_draft_revision (draft_id, revision) deferrable initially deferred`.execute(db);
      await sql`alter table mail_draft add constraint mail_draft_approved_revision_fkey foreign key (id, approved_revision, approved_digest) references mail_draft_revision (draft_id, revision, digest)`.execute(db);
      await db.schema.createIndex("mail_draft_club_idx").on("mail_draft").column("club_id").execute();

      // 審核事件：每個動作一列，只新增、不修改
      await db.schema
        .createTable("mail_review_event")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("draft_id", "uuid", (col) => col.notNull())
        .addColumn("revision", "integer", (col) => col.notNull())
        // 草稿版本的指紋，不是審核事件檔案的指紋
        .addColumn("digest", "text", (col) => col.notNull())
        .addColumn("action", "text", (col) => col.notNull())
        // 系統自動失效時是空的
        .addColumn("actor", "text")
        .addColumn("note", "text")
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addForeignKeyConstraint(
          "mail_review_event_revision_fkey",
          ["draft_id", "revision", "digest"],
          "mail_draft_revision",
          ["draft_id", "revision", "digest"],
          (fk) => fk.onDelete("cascade"),
        )
        .addCheckConstraint(
          "mail_review_event_action_valid",
          sql`action in ('submit', 'approve', 'reject', 'invalidate')`,
        )
        .addCheckConstraint(
          "mail_review_event_actor_present",
          sql`case when actor is null then action = 'invalidate' else btrim(actor) <> '' end`,
        )
        .execute();
      await db.schema
        .createIndex("mail_review_event_draft_idx")
        .on("mail_review_event")
        .columns(["draft_id", "created_at"])
        .execute();

      // 寄送：每按一次寄出一列
      await db.schema
        .createTable("mail_send_attempt")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("club_id", "uuid", (col) => col.notNull())
        .addColumn("draft_id", "uuid", (col) => col.notNull())
        .addColumn("revision", "integer", (col) => col.notNull())
        .addColumn("digest", "text", (col) => col.notNull())
        .addColumn("status", "text", (col) => col.notNull().defaultTo("sending"))
        // 我們寄出前自己產生的 Message-ID
        .addColumn("message_id_header", "text", (col) => col.notNull().unique())
        // Gmail 回傳的 ID
        .addColumn("gmail_message_id", "text", (col) => col.unique())
        // 只能放固定代碼與固定說明，不能放 token 或信件全文
        .addColumn("error_code", "text")
        .addColumn("error_summary", "text")
        .addColumn("requested_by", "text", (col) => col.notNull())
        .addColumn("started_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("finished_at", "timestamptz")
        // 結果不明時，由人確認到底有沒有寄出
        .addColumn("resolution", "text")
        .addColumn("resolved_by", "text")
        .addColumn("resolved_at", "timestamptz")
        .addForeignKeyConstraint(
          "mail_send_attempt_draft_fkey",
          ["draft_id", "club_id"],
          "mail_draft",
          ["id", "club_id"],
          (fk) => fk.onDelete("cascade"),
        )
        .addForeignKeyConstraint(
          "mail_send_attempt_revision_fkey",
          ["draft_id", "revision", "digest"],
          "mail_draft_revision",
          ["draft_id", "revision", "digest"],
          (fk) => fk.onDelete("cascade"),
        )
        .addCheckConstraint("mail_send_attempt_status_valid", sql`status in ('sending', 'sent', 'failed', 'unknown')`)
        // 不能有空白或換行，避免被塞進其他信件標頭
        .addCheckConstraint(
          "mail_send_attempt_message_id_format",
          sql`message_id_header ~ '^<[^<>@[:space:]]+@[^<>@[:space:]]+>$' and length(message_id_header) <= 255`,
        )
        .addCheckConstraint(
          "mail_send_attempt_gmail_id_only_sent",
          sql`gmail_message_id is null or (status = 'sent' and btrim(gmail_message_id) <> '')`,
        )
        // coalesce：resolution 是空的時候要當成「沒有確認」，不能讓 null 放行
        .addCheckConstraint(
          "mail_send_attempt_sent_has_evidence",
          sql`status <> 'sent' or gmail_message_id is not null or coalesce(resolution = 'confirmed_sent', false)`,
        )
        .addCheckConstraint(
          "mail_send_attempt_finished_matches_status",
          sql`(status in ('sent', 'failed')) = (finished_at is not null)`,
        )
        .addCheckConstraint(
          "mail_send_attempt_resolution_complete",
          sql`(resolution is null and resolved_by is null and resolved_at is null) or (resolution is not null and resolved_by is not null and btrim(resolved_by) <> '' and resolved_at is not null)`,
        )
        .addCheckConstraint(
          "mail_send_attempt_resolution_matches_status",
          sql`resolution is null or (resolution = 'confirmed_sent' and status = 'sent') or (resolution = 'confirmed_not_sent' and status = 'failed')`,
        )
        .addCheckConstraint("mail_send_attempt_requested_by_present", sql`btrim(requested_by) <> ''`)
        .addCheckConstraint("mail_send_attempt_error_code_format", sql`error_code ~ '^[a-z0-9_]{1,64}$'`)
        .addCheckConstraint("mail_send_attempt_error_summary_short", sql`length(error_summary) <= 200`)
        .execute();

      // 同一封信最多一列「寄送中、結果不明、已寄出」，只有失敗才能再寄
      await sql`create unique index mail_send_attempt_one_open_or_sent on mail_send_attempt (draft_id) where status in ('sending', 'unknown', 'sent')`.execute(db);
      // 計算每日額度用
      await db.schema
        .createIndex("mail_send_attempt_club_started_idx")
        .on("mail_send_attempt")
        .columns(["club_id", "started_at"])
        .execute();
      // 找出寄送中超過 5 分鐘的列用
      await sql`create index mail_send_attempt_sending_idx on mail_send_attempt (started_at) where status = 'sending'`.execute(db);

      // ── trigger：資料庫在新增、修改、刪除前自動檢查 ──

      // 不能修改
      await sql`
create function mail_reject_update() returns trigger language plpgsql as $$
begin
  raise exception '% rows cannot be updated', tg_table_name using errcode = 'restrict_violation';
end
$$`.execute(db);
      // 不能直接刪；刪社團時由外鍵連帶刪除（trigger 深度 2 以上）可以
      await sql`
create function mail_reject_direct_delete() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() < 2 then
    raise exception '% rows cannot be deleted directly', tg_table_name using errcode = 'restrict_violation';
  end if;
  return old;
end
$$`.execute(db);
      // 登記寄送時，版本和指紋必須是目前的核准。鎖住草稿列，避免檢查的同時有人改信
      await sql`
create function mail_send_attempt_require_approval() returns trigger language plpgsql as $$
begin
  perform 1 from mail_draft
    where id = new.draft_id and approved_revision = new.revision and approved_digest = new.digest
    for share;
  if not found then
    raise exception 'draft revision is not approved'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_approved';
  end if;
  return new;
end
$$`.execute(db);
      // 登記後不能換成別的信或版本，否則等於繞過核准；狀態也只能往前走，
      // 已寄出、失敗是最終結果，不能改回寄送中
      await sql`
create function mail_send_attempt_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.club_id, new.draft_id, new.revision, new.digest, new.message_id_header, new.requested_by, new.started_at)
     is distinct from
     (old.id, old.club_id, old.draft_id, old.revision, old.digest, old.message_id_header, old.requested_by, old.started_at) then
    raise exception 'send attempt identity cannot change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_identity_fixed';
  end if;
  if new.status <> old.status and not (
    (old.status = 'sending' and new.status in ('sent', 'failed', 'unknown')) or
    (old.status = 'unknown' and new.status in ('sent', 'failed'))
  ) then
    raise exception 'invalid send status change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_status_change';
  end if;
  return new;
end
$$`.execute(db);

      for (const table of ["mail_draft_revision", "mail_review_event"]) {
        await sql`create trigger ${sql.ref(`${table}_no_update`)} before update on ${sql.table(table)} for each row execute function mail_reject_update()`.execute(db);
      }
      for (const table of ["mail_draft", "mail_draft_revision", "mail_review_event", "mail_send_attempt"]) {
        await sql`create trigger ${sql.ref(`${table}_no_delete`)} before delete on ${sql.table(table)} for each row execute function mail_reject_direct_delete()`.execute(db);
        await sql`create trigger ${sql.ref(`${table}_no_truncate`)} before truncate on ${sql.table(table)} for each statement execute function mail_reject_direct_delete()`.execute(db);
      }
      await sql`create trigger mail_send_attempt_approved before insert on mail_send_attempt for each row execute function mail_send_attempt_require_approval()`.execute(db);
      await sql`create trigger mail_send_attempt_guard before update on mail_send_attempt for each row execute function mail_send_attempt_guard_update()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await db.schema.alterTable("mail_draft").dropConstraint("mail_draft_current_revision_fkey").execute();
      await db.schema.alterTable("mail_draft").dropConstraint("mail_draft_approved_revision_fkey").execute();
      await db.schema.dropTable("mail_send_attempt").execute();
      await db.schema.dropTable("mail_review_event").execute();
      await db.schema.dropTable("mail_draft_revision").execute();
      await db.schema.dropTable("mail_draft").execute();
      await sql`drop function mail_send_attempt_guard_update()`.execute(db);
      await sql`drop function mail_send_attempt_require_approval()`.execute(db);
      await sql`drop function mail_reject_direct_delete()`.execute(db);
      await sql`drop function mail_reject_update()`.execute(db);
    },
  },
  // 寄送作業補欄位（D-033 12/12 補充、蘇的 attempt 契約）：同一次按寄出的冪等鍵、額度日期、
  // 版本（每次改狀態 +1，用來做條件式更新）、單次領取（execution）與「已開始呼叫 Gmail」記號。
  // 008 已套用到 dev，不能改，所以另開一個。
  "2026-12-12-009-mail-send-dispatch": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("mail_send_attempt")
        // 前端每按一次寄出產生一個；同社團重複送出同一個 requestId 只會登記一次
        .addColumn("request_id", "text", (col) => col.notNull().defaultTo(sql`gen_random_uuid()::text`))
        // 算每日 30 封用的台灣日期（登記當天）；之後不能改
        .addColumn("quota_date", "date", (col) => col.notNull().defaultTo(sql`(now() at time zone 'Asia/Taipei')::date`))
        .addColumn("version", "integer", (col) => col.notNull().defaultTo(1))
        // 單次領取：Gmail Adapter 領走這一列時填上，之後不能再領
        .addColumn("execution_id", "uuid")
        .addColumn("execution_version", "integer")
        .addColumn("dispatch_taken_at", "timestamptz")
        // 真的要呼叫 Gmail 前填上；填了之後結果不明只能人工確認，不能當成「確定沒寄」
        .addColumn("http_started_at", "timestamptz")
        .execute();
      const attempt = () => db.schema.alterTable("mail_send_attempt");
      await attempt().addUniqueConstraint("mail_send_attempt_request_key", ["club_id", "request_id"]).execute();
      await attempt().addCheckConstraint("mail_send_attempt_request_id_present", sql`btrim(request_id) <> '' and length(request_id) <= 100`).execute();
      await attempt().addCheckConstraint("mail_send_attempt_version_positive", sql`version >= 1`).execute();
      await attempt()
        .addCheckConstraint(
          "mail_send_attempt_execution_complete",
          sql`(execution_id is null) = (execution_version is null) and (execution_id is null) = (dispatch_taken_at is null)`,
        )
        .execute();
      await attempt().addCheckConstraint("mail_send_attempt_http_after_take", sql`http_started_at is null or execution_id is not null`).execute();
      await sql`
create or replace function mail_send_attempt_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.club_id, new.draft_id, new.revision, new.digest, new.message_id_header, new.requested_by, new.started_at, new.request_id, new.quota_date)
     is distinct from
     (old.id, old.club_id, old.draft_id, old.revision, old.digest, old.message_id_header, old.requested_by, old.started_at, old.request_id, old.quota_date) then
    raise exception 'send attempt identity cannot change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_identity_fixed';
  end if;
  -- 每次修改版本都要剛好 +1，條件式更新（WHERE version = n）才可靠
  if new.version <> old.version + 1 then
    raise exception 'send attempt version must increase by one'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_version_step';
  end if;
  -- 只能領取一次；領了就不能換人或清掉
  if old.execution_id is not null and (new.execution_id, new.execution_version, new.dispatch_taken_at)
     is distinct from (old.execution_id, old.execution_version, old.dispatch_taken_at) then
    raise exception 'send attempt dispatch already taken'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_take_once';
  end if;
  if old.http_started_at is not null and new.http_started_at is distinct from old.http_started_at then
    raise exception 'send attempt http start cannot change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_http_once';
  end if;
  if new.status <> old.status and not (
    (old.status = 'sending' and new.status in ('sent', 'failed', 'unknown')) or
    (old.status = 'unknown' and new.status in ('sent', 'failed'))
  ) then
    raise exception 'invalid send status change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_status_change';
  end if;
  return new;
end
$$`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await sql`
create or replace function mail_send_attempt_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.club_id, new.draft_id, new.revision, new.digest, new.message_id_header, new.requested_by, new.started_at)
     is distinct from
     (old.id, old.club_id, old.draft_id, old.revision, old.digest, old.message_id_header, old.requested_by, old.started_at) then
    raise exception 'send attempt identity cannot change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_identity_fixed';
  end if;
  if new.status <> old.status and not (
    (old.status = 'sending' and new.status in ('sent', 'failed', 'unknown')) or
    (old.status = 'unknown' and new.status in ('sent', 'failed'))
  ) then
    raise exception 'invalid send status change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_status_change';
  end if;
  return new;
end
$$`.execute(db);
      await db.schema.alterTable("mail_send_attempt").dropConstraint("mail_send_attempt_request_key").execute();
      for (const column of ["request_id", "quota_date", "version", "execution_id", "execution_version", "dispatch_taken_at", "http_started_at"]) {
        await db.schema.alterTable("mail_send_attempt").dropColumn(column).execute();
      }
    },
  },
  // 寄送第二段（12/12）：交易 B 要用的 Outbox（④回寫工作）與人工確認後的衝突事件，
  // 以及修正 009：beginGmailHttp 只記下「已開始呼叫 Gmail」，蘇的契約規定這一步不能改 version。
  "2026-12-12-010-mail-send-outbox": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("mail_send_attempt")
        // 交易 A 綁定的①②資料版本與更新時間（蘇的 SendAttemptBinding、④回寫要用）
        .addColumn("vendor_revision", "text")
        .addColumn("reference_revision", "text")
        .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .execute();
      await sql`
create or replace function mail_send_attempt_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.club_id, new.draft_id, new.revision, new.digest, new.message_id_header, new.requested_by, new.started_at, new.request_id, new.quota_date, new.vendor_revision, new.reference_revision)
     is distinct from
     (old.id, old.club_id, old.draft_id, old.revision, old.digest, old.message_id_header, old.requested_by, old.started_at, old.request_id, old.quota_date, old.vendor_revision, old.reference_revision) then
    raise exception 'send attempt identity cannot change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_identity_fixed';
  end if;
  -- 每次修改版本 +1；唯一例外是寄送中「第一次記下開始呼叫 Gmail」，這一步版本不變
  if new.version <> old.version + 1 and not (
    new.version = old.version and old.status = 'sending' and new.status = 'sending' and
    old.http_started_at is null and new.http_started_at is not null
  ) then
    raise exception 'send attempt version must increase by one'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_version_step';
  end if;
  if old.execution_id is not null and (new.execution_id, new.execution_version, new.dispatch_taken_at)
     is distinct from (old.execution_id, old.execution_version, old.dispatch_taken_at) then
    raise exception 'send attempt dispatch already taken'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_take_once';
  end if;
  if old.http_started_at is not null and new.http_started_at is distinct from old.http_started_at then
    raise exception 'send attempt http start cannot change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_http_once';
  end if;
  if new.status <> old.status and not (
    (old.status = 'sending' and new.status in ('sent', 'failed', 'unknown')) or
    (old.status = 'unknown' and new.status in ('sent', 'failed'))
  ) then
    raise exception 'invalid send status change'
      using errcode = 'check_violation', constraint = 'mail_send_attempt_status_change';
  end if;
  return new;
end
$$`.execute(db);

      // ④回寫工作（Outbox）：寄出成功時與 sent 同一個交易新增，一封寄出的信一列
      await db.schema
        .createTable("mail_writeback_job")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("club_id", "uuid", (col) => col.notNull().references("club.id").onDelete("cascade"))
        .addColumn("attempt_id", "uuid", (col) => col.notNull().unique().references("mail_send_attempt.id").onDelete("cascade"))
        // ④「信件 ID」，固定不變
        .addColumn("mail_id", "text", (col) => col.notNull())
        // 寄出當下社團的試算表；之後社團換試算表，這筆工作也不會跑去寫新的那份
        .addColumn("spreadsheet_id", "text")
        .addColumn("status", "text", (col) => col.notNull().defaultTo("pending"))
        .addColumn("version", "integer", (col) => col.notNull().defaultTo(1))
        // 目前誰在處理（lease）；過期後別人可以接手，但開始寫過的只能核對
        .addColumn("claim_id", "uuid")
        .addColumn("lease_until", "timestamptz")
        // 開始寫④的時間與那一列的 SHA-256；填了之後不能再寫一次
        .addColumn("append_started_at", "timestamptz")
        .addColumn("row_sha256", "text")
        .addColumn("last_code", "text")
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addUniqueConstraint("mail_writeback_job_mail_key", ["club_id", "mail_id"])
        .addCheckConstraint("mail_writeback_job_status_valid", sql`status in ('pending', 'complete', 'needs_review')`)
        .addCheckConstraint("mail_writeback_job_mail_id_present", sql`btrim(mail_id) <> ''`)
        .addCheckConstraint("mail_writeback_job_append_has_sha", sql`(append_started_at is null) = (row_sha256 is null)`)
        .addCheckConstraint("mail_writeback_job_row_sha_format", sql`row_sha256 ~ '^[0-9a-f]{64}$'`)
        .addCheckConstraint("mail_writeback_job_claim_complete", sql`(claim_id is null) = (lease_until is null)`)
        .addCheckConstraint("mail_writeback_job_last_code_format", sql`last_code ~ '^[a-z0-9_]{1,64}$'`)
        .execute();
      await sql`create index mail_writeback_job_open_idx on mail_writeback_job (club_id, created_at) where status <> 'complete'`.execute(db);
      await sql`
create function mail_writeback_job_guard_update() returns trigger language plpgsql as $$
begin
  if (new.id, new.club_id, new.attempt_id, new.mail_id, new.spreadsheet_id, new.created_at)
     is distinct from (old.id, old.club_id, old.attempt_id, old.mail_id, old.spreadsheet_id, old.created_at) then
    raise exception 'writeback job identity cannot change'
      using errcode = 'check_violation', constraint = 'mail_writeback_job_identity_fixed';
  end if;
  if new.version <> old.version + 1 then
    raise exception 'writeback job version must increase by one'
      using errcode = 'check_violation', constraint = 'mail_writeback_job_version_step';
  end if;
  -- 開始寫過④就不能清掉或換一列（只能核對，不能再寫一次）
  if old.append_started_at is not null and (new.append_started_at, new.row_sha256) is distinct from (old.append_started_at, old.row_sha256) then
    raise exception 'writeback append already started'
      using errcode = 'check_violation', constraint = 'mail_writeback_job_append_once';
  end if;
  if old.status = 'complete' and new.status <> 'complete' then
    raise exception 'writeback job already complete'
      using errcode = 'check_violation', constraint = 'mail_writeback_job_status_change';
  end if;
  return new;
end
$$`.execute(db);
      await sql`create trigger mail_writeback_job_guard before update on mail_writeback_job for each row execute function mail_writeback_job_guard_update()`.execute(db);

      // 人工確認之後才收到的 Gmail 成功：不覆寫人工結論，只新增一筆事件（D-033 12/12 補充①）
      await db.schema
        .createTable("mail_send_conflict")
        .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
        .addColumn("attempt_id", "uuid", (col) => col.notNull().references("mail_send_attempt.id").onDelete("cascade"))
        .addColumn("execution_id", "uuid", (col) => col.notNull())
        .addColumn("gmail_message_id", "text", (col) => col.notNull())
        .addColumn("code", "text", (col) => col.notNull())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addCheckConstraint("mail_send_conflict_code_format", sql`code ~ '^[a-z0-9_]{1,64}$'`)
        .execute();
      for (const table of ["mail_writeback_job", "mail_send_conflict"]) {
        await sql`create trigger ${sql.ref(`${table}_no_delete`)} before delete on ${sql.table(table)} for each row execute function mail_reject_direct_delete()`.execute(db);
      }
      await sql`create trigger mail_send_conflict_no_update before update on mail_send_conflict for each row execute function mail_reject_update()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("mail_send_conflict").execute();
      await db.schema.dropTable("mail_writeback_job").execute();
      await sql`drop function mail_writeback_job_guard_update()`.execute(db);
      for (const column of ["vendor_revision", "reference_revision", "updated_at"]) {
        await db.schema.alterTable("mail_send_attempt").dropColumn(column).execute();
      }
      // trigger 函式回到 009 的版本，由重新執行 009 的 up 處理；down 只在 dev 用
    },
  },
  // 匯入改版（D-041，12/13）：import_batch 多記兩件事
  // - kind：upload 上傳新檔案／staging 從舊資料封存區補寫（疑似重複、整理失敗、舊版匯入留下的列）
  // - column_mapping：每個來源的欄位對應（只有欄位名稱和去處，沒有廠商資料），之後重新整理「整理失敗」的列用
  // 寫入步驟不用改：新流程只寫 vendors_create → vendors_update → staging，trigger 只擋往回走、可以跳過 events、records
  "2026-12-13-011-import-batch-kind": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("import_batch")
        .addColumn("kind", "text", (col) => col.notNull().defaultTo("upload"))
        .execute();
      await db.schema.alterTable("import_batch").addColumn("column_mapping", "jsonb").execute();
      await db.schema
        .alterTable("import_batch")
        .addCheckConstraint("import_batch_kind_valid", sql`kind in ('upload', 'staging')`)
        .execute();
      // 欄位對應是 JSON 陣列，最多 20 個來源（舊的批次沒有；新的上傳一定有，由程式檢查）
      await db.schema
        .alterTable("import_batch")
        .addCheckConstraint(
          "import_batch_column_mapping_shape",
          sql`column_mapping is null or (jsonb_typeof(column_mapping) = 'array' and jsonb_array_length(column_mapping) between 1 and 20 and pg_column_size(column_mapping) <= 65536)`,
        )
        .execute();
      // kind 和欄位對應建立後就不能改
      await sql`
create function import_batch_kind_fixed() returns trigger language plpgsql as $$
begin
  if (new.kind, new.column_mapping) is distinct from (old.kind, old.column_mapping) then
    raise exception 'import batch kind and mapping cannot change'
      using errcode = 'check_violation', constraint = 'import_batch_kind_fixed';
  end if;
  return new;
end
$$`.execute(db);
      await sql`create trigger import_batch_kind_fixed before update on import_batch for each row execute function import_batch_kind_fixed()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await sql`drop trigger import_batch_kind_fixed on import_batch`.execute(db);
      await sql`drop function import_batch_kind_fixed()`.execute(db);
      await db.schema.alterTable("import_batch").dropColumn("column_mapping").execute();
      await db.schema.alterTable("import_batch").dropColumn("kind").execute();
    },
  },
  // ---- A 線（匯入舊資料，M5）：2026-12-16-1xx ----
  // 匯入紀錄分頁要顯示檔名和結果數字：
  // - source_name：這批來自哪些檔案（只有檔名，例如「歷屆廠商.xlsx、113 學年.csv」；不存檔案內容）。建立後不能改
  // - result_counts：寫入完成時的結果數字（新增幾家、更新幾家、留在封存區幾列…，只有數字）。只能在標成完成的那一次寫入
  // 舊批次兩個都是 null，畫面顯示「—」。
  "2026-12-16-101-import-batch-meta": {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("import_batch").addColumn("source_name", "text").execute();
      await db.schema.alterTable("import_batch").addColumn("result_counts", "jsonb").execute();
      await db.schema
        .alterTable("import_batch")
        .addCheckConstraint(
          "import_batch_source_name_format",
          sql`source_name is null or (btrim(source_name) <> '' and length(source_name) <= 300)`,
        )
        .execute();
      await db.schema
        .alterTable("import_batch")
        .addCheckConstraint(
          "import_batch_result_counts_shape",
          sql`result_counts is null or (jsonb_typeof(result_counts) = 'object' and pg_column_size(result_counts) <= 2048)`,
        )
        .execute();
      await sql`
create function import_batch_meta_guard() returns trigger language plpgsql as $$
begin
  if new.source_name is distinct from old.source_name then
    raise exception 'import batch source name cannot change'
      using errcode = 'check_violation', constraint = 'import_batch_source_name_fixed';
  end if;
  if new.result_counts is distinct from old.result_counts
     and not (old.result_counts is null and old.status = 'in_progress' and new.status = 'completed') then
    raise exception 'import batch result counts only set on completion'
      using errcode = 'check_violation', constraint = 'import_batch_result_counts_on_complete';
  end if;
  return new;
end
$$`.execute(db);
      await sql`create trigger import_batch_meta_guard before update on import_batch for each row execute function import_batch_meta_guard()`.execute(db);
    },

    async down(db: Kysely<unknown>) {
      await sql`drop trigger import_batch_meta_guard on import_batch`.execute(db);
      await sql`drop function import_batch_meta_guard()`.execute(db);
      await db.schema.alterTable("import_batch").dropColumn("result_counts").execute();
      await db.schema.alterTable("import_batch").dropColumn("source_name").execute();
    },
  },
  // 社團選了「沒有舊資料，略過」匯入的時間（M5）；null＝沒有略過。首頁（B 線 M6）讀這欄決定匯入卡怎麼顯示。
  "2026-12-16-102-club-import-skipped": {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("club").addColumn("import_skipped_at", "timestamptz").execute();
    },

    async down(db: Kysely<unknown>) {
      await db.schema.alterTable("club").dropColumn("import_skipped_at").execute();
    },
  },

  // ── B 線（2026-12-16-2xx）──────────────────────────────────────────
  // 分配廠商（M7，12/15）：分配以「活動」為單位，同一家廠商在不同活動可以分給不同人。
  // vendor_id、event_id 是社團試算表上的 ID（跟 mail_draft 一樣）；寫入前由伺服器再檢查
  // 操作者是公關長、被分配的人是社團成員、廠商與活動存在、廠商沒有要求停止聯絡（lib/assignments/service.ts）。
  "2026-12-16-201-vendor-assignment": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("vendor_assignment")
        .addColumn("club_id", "uuid", (col) => col.notNull().references("club.id").onDelete("cascade"))
        .addColumn("event_id", "text", (col) => col.notNull())
        .addColumn("vendor_id", "text", (col) => col.notNull())
        // 被分配的組員（或公關長自己）的 email，一律小寫
        .addColumn("assignee_email", "text", (col) => col.notNull())
        .addColumn("assigned_by", "text", (col) => col.notNull())
        .addColumn("assigned_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addPrimaryKeyConstraint("vendor_assignment_pkey", ["club_id", "event_id", "vendor_id"])
        .addCheckConstraint("vendor_assignment_email_lowercase", sql`assignee_email = lower(assignee_email) and btrim(assignee_email) <> ''`)
        .addCheckConstraint("vendor_assignment_event_id_format", sql`event_id ~ '^E-[0-9]+$'`)
        .addCheckConstraint("vendor_assignment_vendor_id_format", sql`vendor_id ~ '^V-[0-9]+$'`)
        .execute();
      // 待辦「分配給我」每次打開都要查
      await db.schema.createIndex("vendor_assignment_assignee_idx").on("vendor_assignment").columns(["club_id", "assignee_email"]).execute();
    },

    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("vendor_assignment").execute();
    },
  },
};
