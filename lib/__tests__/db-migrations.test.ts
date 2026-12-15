// 資料表結構：只把 migration 轉成 SQL、不連資料庫，再檢查 SQL 內容。

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { migrationSql } from "../db/migration-sql.ts";
import { migrations } from "../db/migrations.ts";

async function sqlOf(direction: "up" | "down"): Promise<string[]> {
  // 還原要從最新的 migration 開始往回
  const ordered = direction === "up" ? Object.values(migrations) : Object.values(migrations).reverse();
  return (await Promise.all(ordered.map((m) => migrationSql(m, direction)))).flat();
}

const createStatement = (statements: string[], table: string) => {
  const found = statements.find((s) => s.startsWith(`create table "${table}"`));
  assert.ok(found, `找不到 ${table} 的建表 SQL`);
  return found;
};

describe("migration 名稱", () => {
  it("依日期命名，排序就是執行順序", () => {
    const names = Object.keys(migrations);
    assert.deepEqual(names, [...names].sort());
    for (const name of names) assert.match(name, /^\d{4}-\d{2}-\d{2}-\d{3}-[a-z-]+$/);
  });
});

describe("建表（up）", () => {
  it("依序建立社團三張表，再建立建表作業紀錄", async () => {
    const tables = (await sqlOf("up")).flatMap((s) => s.match(/^create table "(\w+)"/)?.[1] ?? []);
    assert.deepEqual(tables, ["club", "club_member", "club_connection", "spreadsheet_provisioning", "import_batch", "user_profile", "mail_draft", "mail_draft_revision", "mail_review_event", "mail_send_attempt", "mail_writeback_job", "mail_send_conflict", "vendor_assignment"]);
  });

  it("club：id、名稱、建立時間", async () => {
    const sql = createStatement(await sqlOf("up"), "club");
    assert.match(sql, /"id" uuid default gen_random_uuid\(\) primary key/);
    assert.match(sql, /"name" text not null/);
    assert.match(sql, /"created_at" timestamptz default now\(\) not null/);
  });

  it("club：試算表 ID 可為空、兩個社團不能共用同一份、格式跟 Sheets 底層一致", async () => {
    const sql = createStatement(await sqlOf("up"), "club");
    assert.match(sql, /"spreadsheet_id" text unique[,)]/);
    assert.doesNotMatch(sql, /"spreadsheet_id" text[^,]*not null/);
    assert.match(sql, /check \(spreadsheet_id ~ '\^\[A-Za-z0-9_-\]\+\$'\)/);
  });

  it("club_connection 沒有試算表 ID（試算表屬於社團，不跟著授權走）", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    assert.doesNotMatch(sql, /spreadsheet/);
  });

  it("club_member：email 整張表唯一（一人只屬於一個社團）、一律小寫", async () => {
    const sql = createStatement(await sqlOf("up"), "club_member");
    assert.match(sql, /"email" text not null unique/);
    assert.match(sql, /check \(email = lower\(email\)\)/);
  });

  it("club_member：角色只能是公關長或組員", async () => {
    const sql = createStatement(await sqlOf("up"), "club_member");
    assert.match(sql, /check \(role in \('pr_lead', 'member'\)\)/);
  });

  it("club_member：屬於某個社團，社團刪除時成員一起刪", async () => {
    const sql = createStatement(await sqlOf("up"), "club_member");
    assert.match(sql, /"club_id" uuid not null references "club" \("id"\) on delete cascade/);
  });

  it("club_connection：一個社團一列（club_id 是主鍵）", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    assert.match(sql, /"club_id" uuid primary key references "club" \("id"\) on delete cascade/);
  });

  it("club_connection：一個社團 Google 帳號只能連一個社團，email 一律小寫", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    assert.match(sql, /"google_email" text not null unique/);
    assert.match(sql, /check \(google_email = lower\(google_email\)\)/);
  });

  it("club_connection：有加密 token、scope、連接者、連接時間，沒有存明文 token 的欄位", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    for (const column of [
      "encrypted_refresh_token",
      "scope",
      "connected_by_user_id",
      "connected_by_email",
      "connected_at",
    ]) {
      assert.match(sql, new RegExp(`"${column}" \\w+`), `缺少欄位 ${column}`);
    }
    // 除了加密那一欄，不能有其他存 token 的欄位。
    // 只看欄位定義（名稱後面接型別），檢查規則的名稱（例如 club_connection_token_state）不算
    const tokenColumns = [...sql.matchAll(/"(\w*token\w*)" (?:text|varchar|bytea|jsonb?)\b/g)].map((m) => m[1]);
    assert.deepEqual(tokenColumns, ["encrypted_refresh_token"]);
  });

  it("club_connection：加密 token 可為空（授權失效時清掉）", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    assert.match(sql, /"encrypted_refresh_token" text[,)]/);
    assert.doesNotMatch(sql, /"encrypted_refresh_token" text not null/);
  });

  it("club_connection：資料庫只接受「有效」「失效」兩種狀態", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    assert.ok(
      sql.includes(
        "check ((encrypted_refresh_token is not null and encrypted_refresh_token <> '' and revoked_at is null) or (encrypted_refresh_token is null and revoked_at is not null))",
      ),
      "缺少 token 狀態檢查",
    );
  });

  it("club_connection：最後更新時間、撤銷時間都可為空（剛連接時兩個都是空的）", async () => {
    const sql = createStatement(await sqlOf("up"), "club_connection");
    assert.match(sql, /"last_refreshed_at" timestamptz[,)]/);
    assert.match(sql, /"revoked_at" timestamptz[,)]/);
  });
});

describe("還原（down）", () => {
  it("反過來刪：先刪建表作業紀錄，最後刪 club", async () => {
    const dropped = (await sqlOf("down")).flatMap((s) => s.match(/^drop table "(\w+)"/)?.[1] ?? []);
    assert.deepEqual(dropped, ["vendor_assignment", "mail_send_conflict", "mail_writeback_job", "mail_send_attempt", "mail_review_event", "mail_draft_revision", "mail_draft", "user_profile", "import_batch", "spreadsheet_provisioning", "club_connection", "club_member", "club"]);
  });
});

describe("寄信四張表", () => {
  it("草稿全文存 text，不用 jsonb（jsonb 會重排欄位，指紋就對不上）", async () => {
    const sql = createStatement(await sqlOf("up"), "mail_draft_revision");
    assert.match(sql, /"content" text not null/);
    assert.match(sql, /encode\(sha256\(convert_to\(content, 'UTF8'\)\), 'hex'\)/);
  });

  it("同一封信最多一列寄送中、結果不明、已寄出（已寄出也算，避免重複寄信）", async () => {
    const index = (await sqlOf("up")).find((s) => s.includes("mail_send_attempt_one_open_or_sent"));
    assert.match(index ?? "", /unique index .* \(draft_id\) where status in \('sending', 'unknown', 'sent'\)/);
  });

  it("登記寄送前由資料庫檢查核准", async () => {
    const all = (await sqlOf("up")).join("\n");
    assert.match(all, /before insert on mail_send_attempt .* mail_send_attempt_require_approval\(\)/);
  });

  it("寄送紀錄沒有存 token 或信件全文的欄位", async () => {
    const sql = createStatement(await sqlOf("up"), "mail_send_attempt");
    assert.doesNotMatch(sql, /"\w*(token|body|content|subject)\w*" text/);
  });

  it("還原時建立的 function 都有刪掉", async () => {
    const created = (await sqlOf("up")).flatMap((s) => s.match(/^create function (\w+)/)?.[1] ?? []);
    const dropped = (await sqlOf("down")).flatMap((s) => s.match(/^drop function (\w+)/)?.[1] ?? []);
    assert.deepEqual(dropped.sort(), created.sort());
  });
});

describe("分配廠商 vendor_assignment（B 線 M7）", () => {
  it("同一社團、同一活動、同一家廠商只能有一筆分配（主鍵）", async () => {
    const sql = createStatement(await sqlOf("up"), "vendor_assignment");
    assert.match(sql, /constraint "vendor_assignment_pkey" primary key \("club_id", "event_id", "vendor_id"\)/);
  });
  it("屬於某個社團，社團刪除時分配一起刪；email 一律小寫、不能空白", async () => {
    const sql = createStatement(await sqlOf("up"), "vendor_assignment");
    assert.match(sql, /"club_id" uuid not null references "club" \("id"\) on delete cascade/);
    assert.match(sql, /"assignee_email" text not null/);
    assert.match(sql, /"assigned_by" text not null/);
    assert.match(sql, /"assigned_at" timestamptz default now\(\) not null/);
    assert.match(sql, /check \(assignee_email = lower\(assignee_email\) and btrim\(assignee_email\) <> ''\)/);
  });
  it("活動ID、廠商ID 的格式跟試算表一致", async () => {
    const sql = createStatement(await sqlOf("up"), "vendor_assignment");
    assert.match(sql, /check \(event_id ~ '\^E-\[0-9\]\+\$'\)/);
    assert.match(sql, /check \(vendor_id ~ '\^V-\[0-9\]\+\$'\)/);
  });
  it("還原時刪掉這張表", async () => {
    const down = await sqlOf("down");
    assert.ok(down.some((s) => s.startsWith('drop table "vendor_assignment"')));
  });
});
