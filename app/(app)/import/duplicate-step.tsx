"use client";

// 第 4 步：疑似重複頁（D-041、D-023）。不能自動合併：A、B 區的整區按鈕也是公關長按的。
// 決定只有「同一家，合併」「不同廠商」，每組都可以「略過」（留在舊資料封存區待處理）。
// 名稱完全相同卻選「不同廠商」要先改名（D-037）。伺服器會用封存區的最新內容重算，再檢查一次。

import { useState } from "react";

import type { FieldConflict } from "@/lib/import/classify";
import { mergeAllInZone, type GroupBlocker, type GroupDecision } from "@/lib/import/vendor-plan";

import type { PendingGroup } from "./import-client";
import { alertBox, buttonPrimary, buttonQuiet, buttonSecondary, muted, selectBox } from "./ui";

const ZONES = [
  { zone: "A", title: "名稱相同、資料一致", hint: "看起來就是同一家，確認後可以全部合併。" },
  { zone: "B", title: "名稱相同、資料有差異", hint: "不一致的欄位已經選好預設值（廠商名單現有的值 → 日期最新的那列 → 資料最完整的那列），可以改。" },
  { zone: "C", title: "名稱相似", hint: "名稱不完全相同，沒有預設，請一組一組看證據再決定。" },
] as const;

function contactText(row: PendingGroup["rows"][number]): string {
  const parts = [row.email, row.phone, row.contactMethod && row.contactMethod !== "Email" && row.contactMethod !== "電話" ? `${row.contactMethod} ${row.contactInfo}` : "", row.contactPerson]
    .filter((part) => part && part.trim());
  return parts.join("・") || "沒有聯絡資料";
}

function ConflictPicker({
  conflict,
  value,
  onChange,
}: {
  conflict: FieldConflict;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:items-center">
      <span className="text-[15px]">{conflict.field}</span>
      <select aria-label={`合併後的${conflict.field}`} value={value} onChange={(e) => onChange(e.target.value)} className={selectBox}>
        {conflict.defaultValue === null && <option value="">請選一個</option>}
        {conflict.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}（{option.from.join("、")}）
          </option>
        ))}
      </select>
    </label>
  );
}

function GroupCard({
  group,
  decision,
  blocker,
  onChange,
}: {
  group: PendingGroup;
  decision: GroupDecision;
  blocker?: GroupBlocker;
  onChange: (decision: GroupDecision) => void;
}) {
  const kind = decision.kind;
  const fields = decision.kind === "merge" ? decision.fields ?? {} : {};
  const names = decision.kind === "separate" ? decision.names ?? {} : {};
  const needTarget = group.existing.length > 1;
  return (
    <div className="bg-white px-4 py-4">
      <p className="font-medium">
        {group.code}
        <span className={`ml-2 text-[15px] font-normal ${muted}`}>{group.rows.length} 列{group.existing.length > 0 ? `，廠商名單已有 ${group.existing.length} 家` : ""}</span>
      </p>
      <ul className="mt-2 space-y-1 text-[15px]">
        {group.existing.map((vendor) => (
          <li key={vendor.id}>
            <span className="rounded bg-[#EAF2F5] px-1.5 py-0.5 text-sm">廠商名單 {vendor.id}</span> {vendor.name}・{vendor.email || vendor.contactInfo || "沒有聯絡資料"}
          </li>
        ))}
        {group.rows.map((row) => (
          <li key={row.id}>
            <span className="rounded bg-[#F2F2F2] px-1.5 py-0.5 text-sm">{row.source} 第 {row.rowNumber} 列</span> {row.vendorName}・{contactText(row)}
            {row.legacy.date || row.legacy.event ? <span className={muted}>（{[row.legacy.event, row.legacy.date ?? row.legacy.dateRaw].filter(Boolean).join("，")}）</span> : null}
          </li>
        ))}
      </ul>
      {group.evidence.length > 0 && <p className={`mt-2 text-[15px] ${muted}`}>判斷依據：{group.evidence.join("；")}</p>}

      <fieldset className="mt-3">
        <legend className="sr-only">{group.code} 的決定</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {([["merge", "同一家，合併"], ["separate", "不同廠商"], ["skip", "略過"]] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-1.5">
              <input
                type="radio"
                name={group.signature}
                checked={kind === value}
                onChange={() => onChange(value === "merge" ? { kind: "merge" } : value === "separate" ? { kind: "separate" } : { kind: "skip" })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {decision.kind === "merge" && (
        <div className="mt-3 space-y-2">
          {needTarget && (
            <label className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:items-center">
              <span className="text-[15px]">併進哪一家</span>
              <select
                value={decision.target ?? ""}
                onChange={(e) => onChange({ ...decision, target: e.target.value || undefined })}
                className={selectBox}
              >
                <option value="">請選一家</option>
                {group.existing.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>{vendor.id} {vendor.name}</option>
                ))}
              </select>
            </label>
          )}
          {group.conflicts.map((conflict) => (
            <ConflictPicker
              key={conflict.field}
              conflict={conflict}
              value={fields[conflict.field] ?? conflict.defaultValue ?? ""}
              onChange={(value) => onChange({ ...decision, fields: { ...fields, [conflict.field]: value } })}
            />
          ))}
          {group.conflicts.length > 0 && <p className={`text-sm ${muted}`}>沒選中的值會寫進聯絡備註，例如「其他 Email：…」。</p>}
        </div>
      )}

      {decision.kind === "separate" && (
        <div className="mt-3 space-y-2">
          <p className={`text-[15px] ${muted}`}>名稱一樣的要先改名才能寫入，例如「全家（公館店）」。</p>
          {group.rows.map((row) => (
            <label key={row.id} className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:items-center">
              <span className="text-[15px]">第 {row.rowNumber} 列的名稱</span>
              <input
                value={names[row.id] ?? row.vendorName}
                maxLength={100}
                onChange={(e) => onChange({ kind: "separate", names: { ...names, [row.id]: e.target.value } })}
                className="rounded-md border border-[#7FA6B3] px-2 py-1.5"
              />
            </label>
          ))}
        </div>
      )}

      {blocker && <p role="alert" className="mt-3 text-[#B3261E]">{blocker.message}</p>}
    </div>
  );
}

/** C 區合併、或併進哪一家還沒選：不能送出 */
function missingChoice(group: PendingGroup, decision: GroupDecision): boolean {
  if (decision.kind !== "merge") return false;
  if (group.existing.length > 1 && !decision.target) return true;
  return group.conflicts.some((c) => c.defaultValue === null && !decision.fields?.[c.field]);
}

export function DuplicateIntro({
  groups,
  written,
  onStart,
  onSkip,
}: {
  groups: number;
  written: number | null;
  onStart: () => void;
  onSkip: () => void;
}) {
  return (
    <section className="mt-6 bg-white px-6 py-6">
      <h2 className="text-xl font-semibold">
        找到 {groups} 組可能是同一家廠商{written !== null ? `，其他 ${written} 家已經寫進廠商名單` : ""}。
      </h2>
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" className={buttonPrimary} onClick={onStart}>現在處理</button>
        <button type="button" className={buttonSecondary} onClick={onSkip}>略過，之後再處理</button>
      </div>
      <p className={`mt-3 ${muted}`}>略過的列會留在舊資料封存區，之後可以從這一頁上方的提示再處理。</p>
    </section>
  );
}

export default function DuplicateStep({
  groups,
  blockers,
  onSubmit,
  onSkip,
}: {
  groups: PendingGroup[];
  blockers: GroupBlocker[];
  onSubmit: (decisions: Record<string, GroupDecision>) => void;
  onSkip: () => void;
}) {
  const [decisions, setDecisions] = useState<Record<string, GroupDecision>>({});
  const decisionOf = (group: PendingGroup): GroupDecision => decisions[group.signature] ?? { kind: "skip" };
  const blockerOf = new Map(blockers.map((b) => [b.signature, b]));
  const incomplete = groups.filter((g) => missingChoice(g, decisionOf(g))).length;
  const chosen = groups.filter((g) => decisionOf(g).kind !== "skip").length;

  return (
    <section className="mt-6">
      <h2 className="text-xl font-semibold">疑似重複的廠商（{groups.length} 組）</h2>
      <p className={`mt-1 ${muted}`}>每組選「同一家，合併」「不同廠商」或「略過」。不會自動合併；略過的組留在舊資料封存區。</p>
      {blockers.length > 0 && (
        <p role="alert" className={`mt-4 ${alertBox}`}>有 {blockers.length} 組還不能寫入，請看下面紅字修改。這批都還沒有寫入。</p>
      )}

      {ZONES.map(({ zone, title, hint }) => {
        const inZone = groups.filter((g) => g.zone === zone);
        if (inZone.length === 0) return null;
        return (
          <div key={zone} className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{title}（{inZone.length} 組）</h3>
              {zone !== "C" && (
                <button type="button" className={buttonSecondary} onClick={() => setDecisions((d) => mergeAllInZone(groups, zone, d))}>
                  {zone === "A" ? "全部合併" : "照預設全部合併"}
                </button>
              )}
            </div>
            <p className={`text-[15px] ${muted}`}>{hint}</p>
            <div className="mt-2 space-y-2">
              {inZone.map((group) => (
                <GroupCard
                  key={group.signature}
                  group={group}
                  decision={decisionOf(group)}
                  blocker={blockerOf.get(group.signature)}
                  onChange={(decision) => setDecisions((d) => ({ ...d, [group.signature]: decision }))}
                />
              ))}
            </div>
          </div>
        );
      })}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={buttonPrimary}
          disabled={incomplete > 0 || chosen === 0}
          onClick={() => onSubmit(Object.fromEntries(Object.entries(decisions).filter(([, d]) => d.kind !== "skip")))}
        >
          寫入
        </button>
        <button type="button" className={buttonQuiet} onClick={onSkip}>全部略過，之後再處理</button>
        {incomplete > 0 && <p className="text-[#B3261E]">還有 {incomplete} 組要選合併後的值或併進哪一家</p>}
        {incomplete === 0 && chosen === 0 && <p className={muted}>還沒有選任何一組</p>}
      </div>
    </section>
  );
}
