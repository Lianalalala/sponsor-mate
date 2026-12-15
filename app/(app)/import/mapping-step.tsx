"use client";

// 第 2 步：欄位對應確認（M3，以目標欄位為主）。只顯示三列：廠商名稱、聯絡方式、備註。
// 每列右邊選「舊表的哪一欄」；程式先選好，有把握的顯示「已自動選好」。
// 其他欄自動只留在舊資料封存區，收合成一行小字。規則在 lib/import/simple-map.ts（純函式、有測試）。

import { useMemo, useState } from "react";

import { Badge, Button, Callout, IconClose, Select, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import type { ColumnProposal, ColumnTarget } from "@/lib/import/column-map";
import {
  archivedColumns,
  autoPicked,
  checkSimpleMap,
  setColumn,
  SIMPLE_FIELDS,
  simpleMapFromProposals,
  targetsFromSimpleMap,
  type SimpleField,
  type SimpleMap,
} from "@/lib/import/simple-map";

import type { AnalyzedSheet } from "./import-client";
import { muted } from "./ui";

const labelOf = (p: ColumnProposal) => p.header || `第 ${p.column + 1} 欄（沒有欄名）`;

function ColumnPicker({
  field,
  label,
  multiple,
  map,
  proposals,
  onChange,
}: {
  field: SimpleField;
  label: string;
  multiple: boolean;
  map: SimpleMap;
  proposals: ColumnProposal[];
  onChange: (map: SimpleMap) => void;
}) {
  const chosen = field === "name" ? (map.name === null ? [] : [map.name]) : map[field];
  const byColumn = new Map(proposals.map((p) => [p.column, p]));

  if (!multiple) {
    return (
      <Select
        aria-label={`「${label}」用舊表的哪一欄`}
        value={map.name ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? setColumn(map, "name", map.name ?? -1, false) : setColumn(map, "name", Number(e.target.value), true))}
        className="w-full sm:w-64"
      >
        <option value="">請選一欄</option>
        {proposals.map((p) => (
          <option key={p.column} value={p.column}>{labelOf(p)}</option>
        ))}
      </Select>
    );
  }

  const rest = proposals.filter((p) => !chosen.includes(p.column));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chosen.map((column) => {
        const p = byColumn.get(column)!;
        return (
          <span key={column} className="inline-flex h-7 items-center gap-1 rounded-control border border-border bg-surface pr-1 pl-2 text-table text-text">
            {labelOf(p)}
            <button
              type="button"
              aria-label={`從「${label}」拿掉「${labelOf(p)}」`}
              className="flex size-5 items-center justify-center rounded-control text-text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-rose"
              onClick={() => onChange(setColumn(map, field, column, false))}
            >
              <IconClose size={12} />
            </button>
          </span>
        );
      })}
      {rest.length > 0 && (
        <Select
          aria-label={`「${label}」再加一欄`}
          value=""
          onChange={(e) => e.target.value !== "" && onChange(setColumn(map, field, Number(e.target.value), true))}
          className="w-40"
        >
          <option value="">{chosen.length === 0 ? "選一欄" : "再加一欄…"}</option>
          {rest.map((p) => (
            <option key={p.column} value={p.column}>{labelOf(p)}</option>
          ))}
        </Select>
      )}
    </div>
  );
}

/** 依三列的選擇，預覽前 3 列會寫進廠商名單的內容 */
function Preview({ sheet, map }: { sheet: AnalyzedSheet; map: SimpleMap }) {
  const cell = (row: string[], columns: number[]) =>
    columns.map((c) => (row[c] ?? "").trim()).filter(Boolean).join("；") || "—";
  const rows = sheet.rows.slice(0, 3);
  return (
    <Table className="mt-4">
      <THead>
        <tr>
          <Th>廠商名稱</Th>
          <Th>聯絡方式</Th>
          <Th>備註</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map((row, i) => (
          <Tr key={i}>
            <Td className="font-medium">{cell(row, map.name === null ? [] : [map.name])}</Td>
            <Td className="max-w-64 truncate">{cell(row, map.contact)}</Td>
            <Td className="max-w-64 truncate">{cell(row, map.notes)}</Td>
          </Tr>
        ))}
      </TBody>
    </Table>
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
  const initial = useMemo(() => simpleMapFromProposals(sheet.proposals), [sheet.proposals]);
  const [map, setMap] = useState<SimpleMap>(initial);
  const check = checkSimpleMap(sheet.proposals, map);
  const archived = archivedColumns(sheet.proposals, map).map((c) => sheet.proposals[c]);
  const last = index === total - 1;

  return (
    <section className="mt-5">
      {total > 1 && <p className="text-caption font-medium text-text-faint">第 {index + 1}／{total} 個分頁或檔案</p>}
      <h2 className="mt-1 text-title font-semibold text-text">
        {sheet.source}<span className={`ml-2 text-body font-normal ${muted}`}>共 {sheet.rows.length} 列</span>
      </h2>
      <p className={`mt-1 text-body ${muted}`}>
        只要確認這三個欄位用舊表的哪一欄。
        {!sheet.aiAvailable && " AI 這次沒有回應，系統先依欄位名稱選好，請看一下。"}
      </p>

      <div className="mt-4 divide-y divide-border rounded-card border border-border bg-canvas">
        {SIMPLE_FIELDS.map(({ field, label, hint, required, multiple }) => (
          <div key={field} className="grid gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-[12rem_1fr] sm:items-center">
            <div>
              <p className="flex items-center gap-2 text-body font-medium text-text">
                {label}
                {required && <span className="text-caption font-normal text-red-fg">必填</span>}
                {autoPicked(initial, map, field) && <Badge tone="green" dot>已自動選好</Badge>}
              </p>
              <p className="text-caption text-text-muted">{hint}</p>
            </div>
            <ColumnPicker field={field} label={label} multiple={multiple} map={map} proposals={sheet.proposals} onChange={setMap} />
          </div>
        ))}
      </div>

      {archived.length > 0 && (
        <details className="mt-3 text-table text-text-muted">
          <summary className="cursor-pointer select-none hover:text-text">
            其他 {archived.length} 欄會保存在舊資料封存區，不會寫進廠商名單
          </summary>
          <ul className="mt-2 space-y-1 pl-4">
            {archived.map((p) => (
              <li key={p.column} className="truncate">
                <span className="text-text">{labelOf(p)}</span>
                <span className="ml-2 text-text-faint">{p.samples.join("、") || "（這欄是空的）"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Preview sheet={sheet} map={map} />

      {check.errors.length > 0 && (
        <Callout tone="error" className="mt-4">
          {check.errors.map((error) => <p key={error}>{error}</p>)}
        </Callout>
      )}
      {check.errors.length === 0 && check.warnings.length > 0 && (
        <Callout tone="warning" className="mt-4">
          {check.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </Callout>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={check.errors.length > 0} onClick={() => onConfirm(targetsFromSimpleMap(sheet.proposals, map))}>
          {last ? "確認，開始整理" : "確認，看下一個"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>換其他檔案</Button>
      </div>
    </section>
  );
}
