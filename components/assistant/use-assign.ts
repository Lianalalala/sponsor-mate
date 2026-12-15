"use client";

import { useCallback } from "react";

import { useToast } from "@/components/ui/client";

// 分配廠商（確認卡、廠商表格共用）：呼叫 /api/assignments，成功後跳 Toast，5 秒內可以「復原」。
// 復原＝把伺服器回傳的「變更前狀態」原樣送回去（伺服器同樣會再檢查一次）。

export interface AssignEntry {
  vendorId: string;
  assigneeEmail: string | null;
}

async function postAssign(eventId: string, entries: AssignEntry[]): Promise<AssignEntry[]> {
  const res = await fetch("/api/assignments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventId, entries }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "分配沒有完成，請重新整理後再試。");
  return data.previous as AssignEntry[];
}

export function useAssign(onChanged?: () => void) {
  const { toast } = useToast();
  return useCallback(async (eventId: string, entries: AssignEntry[], title: string) => {
    const previous = await postAssign(eventId, entries);
    onChanged?.();
    toast({
      title,
      tone: "success",
      duration: 5000,
      action: {
        label: "復原",
        onClick: () => {
          postAssign(eventId, previous)
            .then(() => { onChanged?.(); toast({ title: "已復原", tone: "info" }); })
            .catch((e: Error) => toast({ title: "復原沒有完成", description: e.message, tone: "error" }));
        },
      },
    });
    return previous;
  }, [toast, onChanged]);
}
