"use client";

// 有寫入中／待核對的批次時，匯入頁上方的狀態卡（GOAL-FIX F1）。頁面不會鎖死：下面照樣可以看紀錄。
// 「核對這一批」由伺服器重新讀社團試算表決定結果（lib/import/verify.ts）；這裡只顯示結果、送出公關長的選擇。

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button, Callout } from "@/components/ui";

export type Outcome =
  | { kind: "idle" }
  | { kind: "none" }
  | { kind: "all"; vendors: number }
  | { kind: "partial"; vendors: number; staging: number; rowCount: number; canResume: boolean }
  | { kind: "wait"; message: string };

export default function BatchStatusCard({
  batchId,
  title,
  body,
  demo,
}: {
  batchId: string;
  title: string;
  body: string;
  /** 只給 /dev/preview：固定顯示某個結果，按鈕不送出 */
  demo?: { outcome: Outcome; onAction: () => void };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"check" | "keep" | "resume" | null>(null);
  const [state, setOutcome] = useState<Outcome>({ kind: "idle" });
  const outcome = demo?.outcome ?? state;
  const [refreshing, startTransition] = useTransition();

  const refresh = () => (demo ? demo.onAction() : startTransition(() => router.refresh()));

  async function send(action: "check" | "keep" | "resume") {
    if (demo) return demo.onAction();
    setBusy(action);
    try {
      let response: Response;
      try {
        response = await fetch("/api/import/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ batchId, action }),
        });
      } catch {
        setOutcome({ kind: "wait", message: "連不上伺服器，這批的狀態沒有改變。請確認網路後再試一次。" });
        return;
      }
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const vendors = Number(data.vendorsWritten) || 0;
      if (!response.ok || data.ok !== true) {
        if (data.code === "not_active") return refresh();
        setOutcome({ kind: "wait", message: typeof data.message === "string" ? data.message : "核對時發生錯誤，這批的狀態沒有改變，請稍後再試。" });
        return;
      }
      if (data.resolved === "verified_partial_resume") {
        // 回到上傳頁，帶著要補寫的批次；上傳同一份檔案時，伺服器會跳過這批已寫入的同名廠商
        startTransition(() => {
          router.replace(`/import?resume=${encodeURIComponent(batchId)}`, { scroll: false });
          router.refresh();
        });
        return;
      }
      if (data.resolved === "verified_partial_kept") return refresh();
      if (data.assessment === "none") setOutcome({ kind: "none" });
      else if (data.assessment === "all") setOutcome({ kind: "all", vendors });
      else {
        setOutcome({
          kind: "partial", vendors, staging: Number(data.stagingWritten) || 0, rowCount: Number(data.rowCount) || 0,
          canResume: data.kind === "upload",
        });
      }
    } finally {
      setBusy(null);
    }
  }

  if (outcome.kind === "none") {
    return (
      <Callout tone="success" className="mt-4" title="這批沒有寫進任何資料，可以重新匯入"
        action={<Button size="sm" variant="primary" loading={refreshing} onClick={refresh}>重新匯入</Button>}>
        <p>系統重新讀過社團資料庫，廠商名單和舊資料封存區都沒有這一批的資料。已經解除暫停，重新選擇檔案就可以了。</p>
      </Callout>
    );
  }
  if (outcome.kind === "all") {
    return (
      <Callout tone="success" className="mt-4" title="這批已經全部寫進去了"
        action={<Button size="sm" variant="primary" loading={refreshing} onClick={refresh}>完成</Button>}>
        <p>系統重新讀過社團資料庫，這一批新增了 {outcome.vendors} 家廠商，每一列也都在舊資料封存區留底。已經標成完成，可以在「紀錄」看到。</p>
      </Callout>
    );
  }
  if (outcome.kind === "partial") {
    return (
      <Callout tone="warning" className="mt-4" title="這批只寫進去一部分">
        <p>
          廠商名單已經有這一批的 {outcome.vendors} 家廠商；舊資料封存區留底了 {outcome.staging}／{outcome.rowCount} 列，還差 {Math.max(outcome.rowCount - outcome.staging, 0)} 列。
          已經寫進去的資料不會被刪除。
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {outcome.canResume && (
            <Button size="sm" variant="primary" loading={busy === "resume"} disabled={busy !== null} onClick={() => void send("resume")}>補寫剩下的</Button>
          )}
          <Button size="sm" loading={busy === "keep" || refreshing} disabled={busy !== null} onClick={() => void send("keep")}>保留現狀並解除</Button>
        </div>
        <p className="mt-2 text-caption text-text-muted">
          {outcome.canResume ? "「補寫剩下的」：重新選擇同一份檔案，已經寫進去的同名廠商不會重複寫。" : "這批是從舊資料封存區補寫的：解除後，還沒處理的列會留在封存區，可以從上方的「處理」重新處理。"}
          「保留現狀並解除」：維持現在的資料，解除暫停。
        </p>
      </Callout>
    );
  }
  return (
    <Callout tone="warning" className="mt-4" title={title}
      action={<Button size="sm" variant="primary" loading={busy === "check"} onClick={() => void send("check")}>核對這一批</Button>}>
      <p>{body}</p>
      {outcome.kind === "wait" && (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-red-fg">
          {outcome.message}
          <Button size="sm" variant="ghost" loading={busy === "check"} onClick={() => void send("check")}>稍後再試</Button>
        </p>
      )}
    </Callout>
  );
}
