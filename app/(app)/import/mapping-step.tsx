"use client";

// 第 2 步：欄位對應確認（D-041）。以「欄」為單位，不是逐列。
// A 區必須確認（廠商名稱、聯絡方式相關、AI 沒把握或程式驗證沒過的欄）；B 區 AI 有把握而且格式驗證過，看一眼就好。
// 活動、狀態、日期、只留在封存區的欄不顯示（可以展開修改）。規則在 lib/import/column-map.ts。

import { useState } from "react";

import {
  allowedTargets,
  checkColumnMap,
  TARGET_LABELS,
  type ColumnProposal,
  type ColumnTarget,
} from "@/lib/import/column-map";

import type { AnalyzedSheet } from "./import-client";
import { alertBox, buttonPrimary, buttonQuiet, muted, selectBox, warnBox } from "./ui";

function ColumnRow({
  proposal,
  target,
  onChange,
}: {
  proposal: ColumnProposal;
  target: ColumnTarget;
  onChange: (target: ColumnTarget) => void;
}) {
  const label = proposal.header || `第 ${proposal.column + 1} 欄（沒有欄名）`;
  return (
    <div className="grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[12rem_1fr_15rem] md:items-center">
      <p className="font-medium">{label}</p>
      <p className="min-w-0 truncate text-[15px] text-[#5F7C86]">{proposal.samples.join("、") || "（這欄是空的）"}</p>
      <select
        aria-label={`「${label}」對應到`}
        value={target}
        onChange={(event) => onChange(event.target.value as ColumnTarget)}
        className={selectBox}
      >
        {allowedTargets(proposal).map((option) => (
          <option key={option} value={option}>
            {TARGET_LABELS[option]}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function MappingStep({
  sheet,
  index,
  total,
  onConfirm,
  onCancel,
}: {
  sheet: AnalyzedSheet;
  index: number;
  total: number;
  onConfirm: (targets: ColumnTarget[]) => void;
  onCancel: () => void;
}) {
  const [targets, setTargets] = useState<ColumnTarget[]>(() => sheet.proposals.map((p) => p.target));
  const check = checkColumnMap(targets, sheet.proposals.map((p) => p.contactLike));
  const last = index === total - 1;
  const zones = { A: [] as ColumnProposal[], B: [] as ColumnProposal[], hidden: [] as ColumnProposal[] };
  for (const proposal of sheet.proposals) zones[proposal.zone].push(proposal);

  const row = (proposal: ColumnProposal) => (
    <ColumnRow
      key={proposal.column}
      proposal={proposal}
      target={targets[proposal.column]}
      onChange={(target) => setTargets((current) => current.map((t, i) => (i === proposal.column ? target : t)))}
    />
  );

  return (
    <section className="mt-6">
      {total > 1 && <p className="text-[15px] font-medium text-[#0F5C73]">第 {index + 1}／{total} 個檔案</p>}
      <h2 className="mt-1 text-xl font-semibold">
        {sheet.source}，共 {sheet.rows.length} 列
      </h2>
      <p className={`mt-1 ${muted}`}>
        確認每一欄要放進廠商名單的哪個欄位。只要確認欄位，不用一列一列看。
        {!sheet.aiAvailable && " AI 這次沒有回應，系統先依欄位名稱猜，請每一欄都看一下。"}
      </p>

      <h3 className="mt-6 font-semibold">必須確認</h3>
      <p className={`text-[15px] ${muted}`}>廠商名稱要剛好選一欄。一格混了好幾種聯絡資料的欄，選「混合，交給 AI 拆」。</p>
      <div className="mt-2 divide-y divide-[#D3E2E7] bg-white">{zones.A.map(row)}</div>

      {zones.B.length > 0 && (
        <>
          <h3 className="mt-6 font-semibold">AI 有把握的對應</h3>
          <p className={`text-[15px] ${muted}`}>已經選好、也檢查過格式，看一眼就好；不對可以直接改。</p>
          <div className="mt-2 divide-y divide-[#D3E2E7] bg-white">{zones.B.map(row)}</div>
        </>
      )}

      {zones.hidden.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-[#0F5C73]">
            其他 {zones.hidden.length} 欄：活動、狀態、日期寫進廠商備註，其他只留在舊資料封存區（展開修改）
          </summary>
          <div className="mt-2 divide-y divide-[#D3E2E7] bg-white">{zones.hidden.map(row)}</div>
        </details>
      )}

      {check.errors.length > 0 && (
        <div role="alert" className={`mt-5 ${alertBox}`}>
          {check.errors.map((error) => <p key={error}>{error}</p>)}
        </div>
      )}
      {check.errors.length === 0 && check.warnings.length > 0 && (
        <div role="status" className={`mt-5 ${warnBox}`}>
          {check.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className={buttonPrimary} disabled={check.errors.length > 0} onClick={() => onConfirm(targets)}>
          {last ? "確認並開始整理" : "確認，看下一個檔案"}
        </button>
        <button type="button" className={buttonQuiet} onClick={onCancel}>
          換其他檔案
        </button>
      </div>
    </section>
  );
}
