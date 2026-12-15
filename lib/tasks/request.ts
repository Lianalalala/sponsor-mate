// 頁面用：同一個 request 只讀一次待辦資料（側邊欄徽章、開始設定清單、首頁今日摘要、/tasks 共用）。只能在伺服器端 import。

import { cache } from "react";

import { readImportSkippedSafe } from "../agent/import-skipped.ts";
import { getDb } from "../db/index.ts";
import { getRequestUser } from "../request-user.ts";
import { computeTasks, isActiveEvent, type TaskCategory, type TaskInput } from "./compute.ts";
import { loadTaskInput } from "./load.ts";
import { setupChecklist, type SetupItem } from "./setup.ts";

export type RequestTasks = { status: "ok"; categories: TaskCategory[] } | { status: "unavailable" };

const getRequestInput = cache(async (): Promise<{ input: TaskInput; user: { email: string; clubId: string; role: "pr_lead" | "member" } } | null> => {
  const user = await getRequestUser().catch(() => null);
  if (!user?.role || !user.clubId) return null;
  try {
    return { input: await loadTaskInput({ id: user.id, email: user.email, clubId: user.clubId, role: user.role }), user: { email: user.email, clubId: user.clubId, role: user.role } };
  } catch (error) {
    console.error("tasks: 讀取待辦失敗", error instanceof Error ? error.name : "unknown");
    return null;
  }
});

export const getRequestTasks = cache(async (): Promise<RequestTasks> => {
  const loaded = await getRequestInput();
  if (!loaded) return { status: "unavailable" };
  return { status: "ok", categories: computeTasks(loaded.user.role, loaded.user.email, loaded.input) };
});

/** 公關長的開始設定清單；讀不到或全部完成時是 null */
export const getRequestSetup = cache(async (): Promise<{ items: SetupItem[] } | null> => {
  const loaded = await getRequestInput();
  if (!loaded || loaded.user.role !== "pr_lead") return null;
  try {
    const db = getDb();
    const [members, sent, importSkipped] = await Promise.all([
      db.selectFrom("club_member").select((eb) => eb.fn.countAll<number>().as("n")).where("club_id", "=", loaded.user.clubId).executeTakeFirst(),
      db.selectFrom("mail_send_attempt").select("id").where("club_id", "=", loaded.user.clubId).where("status", "=", "sent").limit(1).execute(),
      readImportSkippedSafe(db, loaded.user.clubId),
    ]);
    return setupChecklist({
      activeEvents: loaded.input.events.filter((e) => isActiveEvent(e.status)).length,
      vendors: loaded.input.vendors.length,
      importSkipped,
      members: Number(members?.n ?? 0),
      sentMails: sent.length,
    });
  } catch {
    return null;
  }
});
