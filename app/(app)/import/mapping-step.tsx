"use client";

// 第 2 步：確認欄位（M3；GOAL-FIX F2 改成一頁看完全部）。
// - 欄位名稱相同的分頁／檔案合成一組，共用一組「廠商名稱・聯絡方式・備註」；欄位不同的組在同一頁分段顯示
// - 每個分頁／檔案有「要匯入」勾選框；看起來像範例或說明的預設不勾，並寫出原因
// - 每列右邊選「舊表的哪一欄」；程式先選好，有把握的顯示「已自動選好」；其他欄只留在舊資料封存區
// 規則在 lib/import/simple-map.ts、lib/import/sheet-groups.ts（純函式、有測試）。

import { useMemo, useState } from "react";

import { Badge, Button, Callout, IconClose, Select, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Checkbox } from "@/components/ui/client";
import { defaultSelection, exampleReason, groupByHeaders } from "@/lib/import/sheet-groups";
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

/** 依三列的選擇，預覽前 3 列會寫進廠商名單的內容（放在有標題的區塊裡，跟設定欄位的區塊分開） */
function Preview({ sheet, map }: { sheet: AnalyzedSheet; map: SimpleMap }) {
  const cell = (row: string[], columns: number[]) =>
    columns.map((c) => (row[c] ?? "").trim()).filter(Boolean).join("；") || "—";
  const rows = sheet.rows.slice(0, 3);
  return (
    <figure className="mt-4 rounded-card border border-dashed border-border-strong bg-surface px-4 py-3">
      <figcaption className="flex flex-wrap items-baseline gap-x-2 text-table">
        <span className="font-medium text-text">預覽：前 {rows.length} 列會這樣寫進廠商名單</span>
        <span className="text-caption text-text-faint">只是示意，還沒有寫入</span>
      </figcaption>
      <Table className="mt-2 bg-canvas">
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
    </figure>
  );
}

/** 一組欄位相同的分頁／檔案：勾選要匯入的、設定一組欄位對應 */
function GroupSection({
  sheets,
  members,
  selected,
  onToggle,
  map,
  initial,
  onChange,
  numbered,
}: {
  sheets: AnalyzedSheet[];
  members: number[];
  selected: boolean[];
  onToggle: (index: number, value: boolean) => void;
  map: SimpleMap;
  initial: SimpleMap;
  onChange: (map: SimpleMap) => void;
  numbered: string | null;
}) {
  const first = sheets[members[0]];
  const proposals = first.proposals;
  const active = members.some((i) => selected[i]);
  const check = checkSimpleMap(proposals, map);
  const archived = archivedColumns(proposals, map).map((c) => proposals[c]);
  const previewSheet = sheets[members.find((i) => selected[i]) ?? members[0]];

  return (
    <section className="mt-5 rounded-card border border-border bg-canvas px-4 py-4">
      {numbered && <p className="text-caption font-medium text-text-faint">{numbered}</p>}
      <ul className="space-y-2">
        {members.map((i) => {
          const sheet = sheets[i];
          const reason = exampleReason(sheet, sheets.length);
          return (
            <li key={sheet.source}>
              <Checkbox
                checked={selected[i]}
                onChange={(e) => onToggle(i, e.target.checked)}
                label={<span><span className="font-medium text-text">{sheet.source}</span><span className={`ml-2 ${muted}`}>{sheet.rows.length} 列・要匯入</span></span>}
              />
              {reason && <p className="mt-0.5 pl-6 text-caption text-text-muted">{selected[i] ? `提醒：${reason}` : `預設不匯入：${reason}`}</p>}
            </li>
          );
        })}
      </ul>

      {active ? (
        <>
          {!first.aiAvailable && <p className={`mt-3 text-table ${muted}`}>AI 這次沒有回應，系統先依欄位名稱選好，請看一下。</p>}
          <div className="mt-3 divide-y divide-border rounded-card border border-border">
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
                <ColumnPicker field={field} label={label} multiple={multiple} map={map} proposals={proposals} onChange={onChange} />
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

          <Preview sheet={previewSheet} map={map} />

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
        </>
      ) : (
        <p className={`mt-3 text-table ${muted}`}>這{members.length > 1 ? "幾" : "個"}分頁不匯入，不用設定欄位。</p>
      )}
    </section>
  );
}

/** 確認後交給整理：要匯入的分頁／檔案和各自的欄位對應（同一組共用） */
export interface MappingResult {
  sheets: AnalyzedSheet[];
  targets: ColumnTarget[][];
}

export default function MappingStep({
  sheets,
  onConfirm,
  onBack,
}: {
  sheets: AnalyzedSheet[];
  onConfirm: (result: MappingResult) => void;
  onBack: () => void;
}) {
  const groups = useMemo(() => groupByHeaders(sheets), [sheets]);
  const initial = useMemo(() => groups.map((g) => simpleMapFromProposals(sheets[g.indices[0]].proposals)), [groups, sheets]);
  const [maps, setMaps] = useState<SimpleMap[]>(initial);
  const [selected, setSelected] = useState<boolean[]>(() => defaultSelection(sheets));

  const activeGroups = groups.map((g, i) => ({ g, i })).filter(({ g }) => g.indices.some((index) => selected[index]));
  const errors = activeGroups.some(({ g, i }) => checkSimpleMap(sheets[g.indices[0]].proposals, maps[i]).errors.length > 0);
  const chosen = selected.filter(Boolean).length;
  const rows = sheets.reduce((n, sheet, i) => n + (selected[i] ? sheet.rows.length : 0), 0);

  function confirm() {
    const result: MappingResult = { sheets: [], targets: [] };
    groups.forEach((group, gi) => {
      const targets = targetsFromSimpleMap(sheets[group.indices[0]].proposals, maps[gi]);
      for (const index of group.indices) {
        if (!selected[index]) continue;
        result.sheets.push(sheets[index]);
        result.targets.push(targets);
      }
    });
    onConfirm(result);
  }

  return (
    <section className="mt-5">
      <h2 className="text-title font-semibold text-text">確認欄位</h2>
      <p className={`mt-1 text-body ${muted}`}>
        {sheets.length > 1 ? `檔案裡有 ${sheets.length} 個分頁或檔案。勾選要匯入的，` : ""}確認「廠商名稱、聯絡方式、備註」各用舊表的哪一欄。
        {groups.length < sheets.length && " 欄位相同的分頁放在一起，只要設定一次。"}
      </p>

      {groups.map((group, gi) => (
        <GroupSection
          key={gi}
          sheets={sheets}
          members={group.indices}
          selected={selected}
          onToggle={(index, value) => setSelected((s) => s.map((v, i) => (i === index ? value : v)))}
          map={maps[gi]}
          initial={initial[gi]}
          onChange={(map) => setMaps((m) => m.map((v, i) => (i === gi ? map : v)))}
          numbered={groups.length > 1 ? `第 ${gi + 1} 組欄位` : null}
        />
      ))}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>上一步</Button>
        <Button variant="primary" disabled={errors || chosen === 0} onClick={confirm}>確認，開始整理</Button>
        <span className="text-caption text-text-muted">
          {chosen === 0 ? "請至少勾選一個要匯入的分頁" : `會整理 ${chosen} 個分頁、共 ${rows} 列`}
        </span>
      </div>
    </section>
  );
}
