// 頁面用：同一個 request 只算一次待辦（側邊欄徽章與 /tasks 共用）。只能在伺服器端 import。

import { cache } from "react";

import { getRequestUser } from "../request-user.ts";
import type { TaskCategory } from "./compute.ts";
import { loadTasks } from "./load.ts";

export type RequestTasks = { status: "ok"; categories: TaskCategory[] } | { status: "unavailable" };

export const getRequestTasks = cache(async (): Promise<RequestTasks> => {
  const user = await getRequestUser().catch(() => null);
  if (!user?.role || !user.clubId) return { status: "unavailable" };
  try {
    return { status: "ok", categories: await loadTasks({ id: user.id, email: user.email, clubId: user.clubId, role: user.role }) };
  } catch (error) {
    console.error("tasks: 讀取待辦失敗", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
});
