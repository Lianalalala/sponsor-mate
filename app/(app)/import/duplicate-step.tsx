"use client";

// 第 4 步：疑似重複頁（D-041、D-023）。不能自動合併：A、B 區的整區按鈕也是公關長按的。
// 決定只有「同一家，合併」「不同廠商」，每組都可以「略過」（留在舊資料封存區待處理）。
// 名稱完全相同卻選「不同廠商」要先改名（D-037）；名稱留空＝這列不匯入（全部留空也可以）。
// 伺服器會用封存區的最新內容重算，再檢查一次。
// 決定由 import-workspace 保管（送出失敗、重新進來都不會消失）。

import { Badge, Button, Callout, Input } from "@/components/ui";
import type { FieldConflict } from "@/lib/import/classify";
import { MAX_NAME_LENGTH, separateAll } from "@/lib/import/duplicate-actions";
import { mergeAllInZone, type GroupBlocker, type GroupDecision } from "@/lib/import/vendor-plan";

import type { PendingGroup } from "./import-client";
import { muted, selectBox } from "./ui";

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
      <span className="text-table text-text">{conflict.field}</span>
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
    <div className="rounded-card border border-border bg-canvas px-4 py-3">
      <p className="text-body font-medium text-text">
        {group.code}
        <span className={`ml-2 text-table font-normal ${muted}`}>{group.rows.length} 列{group.existing.length > 0 ? `，廠商名單已有 ${group.existing.length} 家` : ""}</span>
      </p>
      <ul className="mt-2 space-y-1 text-table text-text">
        {group.existing.map((vendor) => (
          <li key={vendor.id}>
            <Badge tone="blue">廠商名單 {vendor.id}</Badge> {vendor.name}・{vendor.email || vendor.contactInfo || "沒有聯絡資料"}
          </li>
        ))}
        {group.rows.map((row) => (
          <li key={row.id}>
            <Badge>{row.source} 第 {row.rowNumber} 列</Badge> {row.vendorName}・{contactText(row)}
            {row.legacy.date || row.legacy.event ? <span className={muted}>（{[row.legacy.event, row.legacy.date ?? row.legacy.dateRaw].filter(Boolean).join("，")}）</span> : null}
          </li>
        ))}
      </ul>
      {group.evidence.length > 0 && <p className={`mt-2 text-table ${muted}`}>判斷依據：{group.evidence.join("；")}</p>}

      <fieldset className="mt-3">
        <legend className="sr-only">{group.code} 的決定</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-body text-text">
          {([["merge", "同一家，合併"], ["separate", "不同廠商"], ["skip", "略過"]] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-1.5">
              <input
                type="radio"
                className="accent-rose-strong"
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
              <span className="text-table text-text">併進哪一家</span>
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
          {group.conflicts.length > 0 && <p className={`text-caption ${muted}`}>沒選中的值會寫進聯絡備註，例如「其他 Email：…」。</p>}
        </div>
      )}

      {decision.kind === "separate" && (
        <div className="mt-3 space-y-2">
          <p className={`text-table ${muted}`}>
            每一列會各自新增成一家廠商。名稱一樣的要先改名才能寫入，例如「全家（公館店）」。
            <span className="font-medium text-text">名稱留空的列不會匯入</span>（留在舊資料封存區，標成「不匯入」）；全部留空也可以。
          </p>
          {group.rows.map((row) => {
            const value = names[row.id] ?? row.vendorName ?? "";
            const dropped = value.trim() === "";
            const clash = blocker?.rowIds?.includes(row.id) ?? false;
            return (
              <label key={row.id} className="grid gap-1 sm:grid-cols-[12rem_1fr_auto] sm:items-center">
                <span className="text-table text-text">{row.source} 第 {row.rowNumber} 列的名稱</span>
                <Input
                  value={value}
                  maxLength={MAX_NAME_LENGTH}
                  placeholder="留空＝這列不匯入"
                  aria-invalid={clash || undefined}
                  onChange={(e) => onChange({ kind: "separate", names: { ...names, [row.id]: e.target.value } })}
                />
                <span className={`text-caption ${clash ? "text-red-fg" : muted}`}>
                  {dropped ? "這列不匯入" : clash ? "要改名" : ""}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {blocker && <p role="alert" className="mt-3 text-table text-red-fg">{blocker.message}</p>}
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
    <section className="mt-5 rounded-card border border-border bg-canvas px-5 py-5">
      <h2 className="text-title font-semibold text-text">
        找到 {groups} 組可能是同一家廠商{written !== null ? `，其他 ${written} 家已經寫進廠商名單` : ""}。
      </h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={onStart}>現在處理</Button>
        <Button onClick={onSkip}>略過，之後再處理</Button>
      </div>
      <p className={`mt-3 text-table ${muted}`}>略過的列會留在舊資料封存區，之後可以從這一頁上方的提示再處理。</p>
    </section>
  );
}

export default function DuplicateStep({
  groups,
  blockers,
  error,
  decisions,
  onDecisionsChange,
  onSubmit,
  onSkip,
  onBack,
}: {
  groups: PendingGroup[];
  blockers: GroupBlocker[];
  /** 上一次送出時伺服器說的原因（這批還沒寫入） */
  error?: string;
  /** 群組簽章 → 決定；可能含有已經不在這一頁的組（送出時只送這一頁的） */
  decisions: Record<string, GroupDecision>;
  onDecisionsChange: (update: (current: Record<string, GroupDecision>) => Record<string, GroupDecision>) => void;
  onSubmit: (decisions: Record<string, GroupDecision>) => void;
  onSkip: () => void;
  /** 「上一步」回整理結果摘要（不重做已寫入的部分） */
  onBack?: () => void;
}) {
  const setDecisions = onDecisionsChange;
  const decisionOf = (group: PendingGroup): GroupDecision => decisions[group.signature] ?? { kind: "skip" };
  const blockerOf = new Map(blockers.map((b) => [b.signature, b]));
  const incomplete = groups.filter((g) => missingChoice(g, decisionOf(g))).length;
  const chosen = groups.filter((g) => decisionOf(g).kind !== "skip").length;

  return (
    <section className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title font-semibold text-text">疑似重複的廠商（{groups.length} 組）</h2>
        <Button onClick={() => setDecisions((d) => ({ ...d, ...separateAll(groups) }))}>全部當成不同廠商</Button>
      </div>
      <p className={`mt-1 text-body ${muted}`}>
        每組選「同一家，合併」「不同廠商」或「略過」。不會自動合併；略過的組留在舊資料封存區。
        按「全部當成不同廠商」時，同名的會先填好不重複的名稱（例如「示範咖啡（2）」），可以再改；名稱留空的列不會匯入。
      </p>
      {error && (
        <Callout tone="error" className="mt-4" title="這批還沒有寫入">
          <p>{error}</p>
          <p className="mt-1">你選好的決定都還在，修改後再按「寫入」就可以。</p>
        </Callout>
      )}
      {blockers.length > 0 && (
        <Callout tone="error" className="mt-4">有 {blockers.length} 組還不能寫入，請看下面紅字修改。這批都還沒有寫入。</Callout>
      )}

      {ZONES.map(({ zone, title, hint }) => {
        const inZone = groups.filter((g) => g.zone === zone);
        if (inZone.length === 0) return null;
        return (
          <div key={zone} className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-body font-semibold text-text">{title}（{inZone.length} 組）</h3>
              {zone !== "C" && (
                <Button size="sm" onClick={() => setDecisions((d) => mergeAllInZone(groups, zone, d))}>
                  {zone === "A" ? "全部合併" : "照預設全部合併"}
                </Button>
              )}
            </div>
            <p className={`text-table ${muted}`}>{hint}</p>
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

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={incomplete > 0 || chosen === 0}
          onClick={() => onSubmit(Object.fromEntries(groups
            .map((g) => [g.signature, decisionOf(g)] as const)
            .filter(([, d]) => d.kind !== "skip")))}
        >
          寫入
        </Button>
        {onBack && <Button variant="ghost" onClick={onBack}>上一步</Button>}
        <Button variant="ghost" onClick={onSkip}>全部略過，之後再處理</Button>
        {incomplete > 0 && <p className="text-table text-red-fg">還有 {incomplete} 組要選合併後的值或併進哪一家</p>}
        {incomplete === 0 && chosen === 0 && <p className={`text-table ${muted}`}>還沒有選任何一組</p>}
      </div>
    </section>
  );
}
