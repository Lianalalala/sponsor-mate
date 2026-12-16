"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState } from "react";

import { Button, Callout, IconAlert, IconTrash } from "@/components/ui";
import { Checkbox, ConfirmDialog } from "@/components/ui/client";
import { startRouteProgress } from "@/components/ui/route-progress";
import { pathAfterDanger } from "@/lib/account/after-danger";

import { deleteAccountAction, resetClubAction, type DangerState } from "./actions";

// 設定頁的「危險區域」（M11）：重設社團（只有公關長）、刪除我的帳號（所有人）。
// 確認方式：ConfirmDialog 要輸入社團名稱／自己的 Email 才能按「永久刪除，無法復原」。
// 這裡只負責畫面；權限、成員數都在伺服器端（actions.ts → lib/account/purge.ts）再判斷一次。

const CONFIRM_LABEL = "永久刪除，無法復原";

const CLEARED = ["社團資料與組員權限設定", "成員名單與每位成員的個人資料", "社團 Google 帳號的連接（會向 Google 撤銷授權）", "邀約信草稿、審核紀錄、寄信紀錄", "匯入批次、建表作業、廠商分配紀錄"];

export interface DangerZoneProps {
  role: "pr_lead" | "member" | null;
  email: string;
  clubName: string | null;
  /** 有系統建立的試算表、且社團授權有效，才提供「移到垃圾桶」 */
  canTrashSpreadsheet: boolean;
  /** "member" | "lead_blocked" | "lead_alone" | "no_club"（lib/account/purge.ts 的 accountDeletionMode） */
  accountMode: "member" | "lead_blocked" | "lead_alone" | "no_club";
}

function useAfterDone(state: DangerState) {
  const router = useRouter();
  useEffect(() => {
    if (!state?.done) return;
    // 重設社團：不登出（Google 帳號還在），直接進 onboarding；刪帳號：伺服器已清掉登入 cookie，回 Landing 頁（12/16 G3）
    const done = state.done;
    startRouteProgress();
    startTransition(() => {
      router.replace(pathAfterDanger(done));
      router.refresh();
    });
  }, [state, router]);
}

function DriveNote() {
  return (
    <p className="text-table text-text-muted">
      社團 Google 雲端硬碟裡的試算表、資料夾與企劃書<span className="font-medium text-text">不會被刪除</span>，那是社團自己的資料，之後仍可在雲端硬碟開啟。
    </p>
  );
}

function TrashOption({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Checkbox
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      label="也把系統建立的試算表移到垃圾桶（30 天內可在雲端硬碟救回）"
      className="mt-3 text-table"
    />
  );
}

function ResetClub({ clubName, canTrashSpreadsheet }: { clubName: string; canTrashSpreadsheet: boolean }) {
  const [open, setOpen] = useState(false);
  const [trash, setTrash] = useState(false);
  const [state, dispatch, pending] = useActionState(resetClubAction, undefined);
  useAfterDone(state);
  return (
    <DangerRow
      title="重設社團"
      description="刪除這個社團在系統裡的所有資料，所有成員都會被移出。完成後直接回到設定的第一步，重新建立社團。"
      action={<Button variant="danger" size="sm" icon={<IconTrash size={14} />} onClick={() => setOpen(true)}>重設社團</Button>}
    >
      <ConfirmDialog
        open={open}
        onClose={() => { if (!pending) { setOpen(false); setTrash(false); } }}
        onConfirm={() => {
          const form = new FormData();
          form.set("confirm", clubName);
          if (trash) form.set("trash", "on");
          startTransition(() => dispatch(form));
        }}
        title={`重設「${clubName}」`}
        description="以下資料會永久刪除，無法復原："
        confirmLabel={CONFIRM_LABEL}
        confirmText={clubName}
        confirmTextLabel={<>請輸入社團名稱 <span className="font-semibold text-text">{clubName}</span> 確認</>}
        danger
        busy={pending}
      >
        <ul className="mb-3 list-disc space-y-0.5 pl-5 text-table text-text">
          {CLEARED.map((t) => <li key={t}>{t}</li>)}
        </ul>
        <DriveNote />
        {canTrashSpreadsheet && <TrashOption checked={trash} onChange={setTrash} />}
        {state?.error && <Callout tone="error" className="mt-3">{state.error}</Callout>}
        <div className="h-3" />
      </ConfirmDialog>
    </DangerRow>
  );
}

function DeleteAccount({ email, mode, clubName, canTrashSpreadsheet }: { email: string; mode: DangerZoneProps["accountMode"]; clubName: string | null; canTrashSpreadsheet: boolean }) {
  const [open, setOpen] = useState(false);
  const [trash, setTrash] = useState(false);
  const [state, dispatch, pending] = useActionState(deleteAccountAction, undefined);
  useAfterDone(state);
  const blocked = mode === "lead_blocked";
  const description = {
    member: "把你移出社團，並刪除你的個人資料與登入帳號。社團的其他資料不受影響。",
    lead_blocked: "你是公關長，社團還有其他成員。請先到「成員與權限」移除其他成員，或改用上方的「重設社團」。",
    lead_alone: "你是社團唯一的成員：會刪除整個社團的資料（等同重設社團），再刪除你的登入帳號。",
    no_club: "刪除你的個人資料與登入帳號。",
  }[mode];
  return (
    <DangerRow
      title="刪除我的帳號"
      description={description}
      action={<Button variant="danger" size="sm" icon={<IconTrash size={14} />} disabled={blocked} onClick={() => setOpen(true)}>刪除我的帳號</Button>}
    >
      <ConfirmDialog
        open={open}
        onClose={() => { if (!pending) { setOpen(false); setTrash(false); } }}
        onConfirm={() => {
          const form = new FormData();
          form.set("confirm", email);
          if (trash) form.set("trash", "on");
          startTransition(() => dispatch(form));
        }}
        title="刪除我的帳號"
        description={mode === "lead_alone" && clubName ? `會一併刪除「${clubName}」的所有資料，無法復原。` : "你的個人資料與登入帳號會永久刪除，無法復原。"}
        confirmLabel={CONFIRM_LABEL}
        confirmText={email}
        confirmTextLabel={<>請輸入你的 Email <span className="font-semibold text-text">{email}</span> 確認</>}
        danger
        busy={pending}
      >
        {mode === "lead_alone" && (
          <>
            <ul className="mb-3 list-disc space-y-0.5 pl-5 text-table text-text">
              {CLEARED.map((t) => <li key={t}>{t}</li>)}
              <li>你的登入帳號</li>
            </ul>
            <DriveNote />
            {canTrashSpreadsheet && <TrashOption checked={trash} onChange={setTrash} />}
          </>
        )}
        {state?.error && <Callout tone="error" className="mt-3">{state.error}</Callout>}
        <div className="h-3" />
      </ConfirmDialog>
    </DangerRow>
  );
}

function DangerRow({ title, description, action, children }: { title: string; description: string; action: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-red-bg px-4 py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-body font-medium text-text">{title}</p>
        <p className="mt-0.5 text-table text-text-muted">{description}</p>
      </div>
      <div className="shrink-0">{action}</div>
      {children}
    </div>
  );
}

export function DangerZone({ role, email, clubName, canTrashSpreadsheet, accountMode }: DangerZoneProps) {
  return (
    <section aria-labelledby="danger-zone-title" className="overflow-hidden rounded-card border border-red-dot">
      <div className="flex items-center gap-2 border-b border-red-bg bg-red-bg px-4 py-2.5 text-red-fg">
        <IconAlert size={14} />
        <h2 id="danger-zone-title" className="text-body font-semibold">危險區域</h2>
      </div>
      {role === "pr_lead" && clubName && <ResetClub clubName={clubName} canTrashSpreadsheet={canTrashSpreadsheet} />}
      <DeleteAccount email={email} mode={accountMode} clubName={clubName} canTrashSpreadsheet={canTrashSpreadsheet} />
      {role === "pr_lead" && (
        <div className="border-t border-red-bg bg-surface px-4 py-3">
          <DriveNote />
        </div>
      )}
    </section>
  );
}
