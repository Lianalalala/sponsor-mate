// 匯入舊資料的寫入計畫（D-041）：只寫廠商名單（試算表「1. 廠商」）和舊資料封存區（「5. 舊資料暫存」），
// 不寫活動紀錄、往來紀錄，也不建立歷史活動。寫入順序：廠商新增 → 廠商更新 → 封存區。
//
// 這裡只算出「要寫什麼」，不連任何外部服務。伺服器寫入前用試算表的最新內容再算一次，
// 不相信瀏覽器算的結果。
//
// 兩個階段：
//   planImport      整理完先寫「可確定的列」：直接寫入的列寫進廠商名單；每一列都在封存區留底
//                   （疑似重複、整理失敗＝待處理，缺廠商名稱＝不匯入）
//   planDuplicates  疑似重複頁按「寫入」：照公關長的決定新增或更新廠商，封存區那幾列改成已寫入
// 合併一定要公關長決定（D-023），A、B 區的整區按鈕也是公關長按的；程式只給預設值。

import { vendorNameKey } from "../washing/duplicates.ts";
import type { StagingCell, StagingColumn } from "../washing/staging.ts";
import { importSourceLabel, type SheetRow, type VendorColumn } from "../washing/write-plan.ts";
import {
  classifyRows,
  defaultOrder,
  fieldValue,
  MERGE_FIELDS,
  parseMethodValue,
  type Classification,
  type DuplicateGroup,
  type ImportExistingVendor,
  type MergeField,
} from "./classify.ts";
import { appendNotes, legacyLines } from "./notes.ts";
import {
  newStagingRow,
  stagingChanges,
  stagingIdOf,
  type StagingBatch,
  type StagingOutcome,
} from "./staging-row.ts";
import { hasAnyContact, type SourceRow, type VendorCandidate } from "./vendor-row.ts";

export interface StagingUpdate {
  stagingId: string;
  changes: Partial<Record<StagingColumn, StagingCell>>;
}

export interface VendorUpdate {
  vendorId: string;
  changes: Partial<SheetRow<VendorColumn>>;
}

export interface ImportPlan {
  vendorsCreate: SheetRow<VendorColumn>[];
  vendorsUpdate: VendorUpdate[];
  stagingAppend: StagingCell[][];
  stagingUpdate: StagingUpdate[];
}

/** 結果頁的數字：廠商名單用「家」，封存區用「列」 */
export interface ImportSummary {
  /** 這次處理的列數（不含空白列）；驗算用 */
  totalRows: number;
  vendorsCreated: number;
  vendorsUpdated: number;
  /** 寫進廠商名單的列數（合併的組每列都算） */
  writtenRows: number;
  /** 寫進去的廠商裡，沒有任何聯絡方式的家數 */
  noContact: number;
  /** 寫進去的廠商裡，標記停止聯絡的家數 */
  stopContact: number;
  duplicateGroups: number;
  duplicateRows: number;
  failedRows: number;
  noNameRows: number;
  /** 疑似重複頁選「不同廠商」時名稱留空、公關長選擇不匯入的列（留在封存區，標「不匯入」） */
  droppedRows: number;
  /** 程式自動去除的完全相同的列 */
  exactDuplicates: number;
}

/** 驗算：寫進廠商名單的列＋留在封存區的列＋去除的重複列＝總列數 */
export function isBalanced(summary: ImportSummary): boolean {
  return (
    summary.writtenRows + summary.duplicateRows + summary.failedRows + summary.noNameRows + summary.droppedRows +
      summary.exactDuplicates ===
    summary.totalRows
  );
}

/** 第一階段的結果加上疑似重複頁的結果；第二階段寫進去的列從「疑似重複」移到「寫入」 */
export function combineSummaries(first: ImportSummary, second: ImportSummary): ImportSummary {
  return {
    totalRows: first.totalRows,
    vendorsCreated: first.vendorsCreated + second.vendorsCreated,
    vendorsUpdated: first.vendorsUpdated + second.vendorsUpdated,
    writtenRows: first.writtenRows + second.writtenRows,
    noContact: first.noContact + second.noContact,
    stopContact: first.stopContact + second.stopContact,
    duplicateGroups: second.duplicateGroups,
    duplicateRows: second.duplicateRows,
    failedRows: first.failedRows,
    noNameRows: first.noNameRows,
    droppedRows: first.droppedRows + second.droppedRows,
    exactDuplicates: first.exactDuplicates,
  };
}

// ---------- 小工具 ----------

function vendorIdFactory(existing: readonly { id: string }[]): () => string {
  let max = 0;
  for (const { id } of existing) {
    const match = /^V-(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return () => `V-${String(++max).padStart(4, "0")}`;
}

const yesNo = (value: boolean) => (value ? "是" : "否");

function newVendorRow(
  id: string,
  values: {
    name: string; email: string; phone: string; method: string; info: string; person: string;
    title: string; industry: string; other: string; contactNote: string; notes: string; stop: boolean;
  },
  batch: StagingBatch,
): SheetRow<VendorColumn> {
  return {
    廠商ID: id,
    廠商名稱: values.name,
    產業類別: values.industry,
    聯絡窗口: values.person,
    窗口職稱: values.title,
    主要聯絡方式: values.method,
    主要聯絡資訊: values.method && values.method !== "Email" ? values.info : "",
    Email: values.email,
    電話: values.phone,
    其他聯絡管道: values.other,
    聯絡備註: values.contactNote,
    廠商主動要求停止聯絡: yesNo(values.stop),
    備註: values.notes,
    資料來源: importSourceLabel(batch.batchId),
    最後更新時間: batch.createdAt,
    最後更新人: batch.createdBy,
  };
}

function rowNotes(rows: VendorCandidate[]): string[] {
  return [...rows.map((row) => row.notes).filter(Boolean), ...legacyLines(rows.map((row) => row.legacy))];
}

function candidateVendorRow(id: string, row: VendorCandidate, batch: StagingBatch, name = row.vendorName ?? ""): SheetRow<VendorColumn> {
  return newVendorRow(id, {
    name,
    email: row.email ?? "",
    phone: row.phone,
    method: row.contactMethod ?? "",
    info: row.contactInfo,
    person: row.contactPerson,
    title: row.title,
    industry: row.industry,
    other: row.otherChannels,
    contactNote: row.contactNote,
    notes: appendNotes("", rowNotes([row])),
    stop: row.stopContact,
  }, batch);
}

function contactOf(row: SheetRow<VendorColumn>) {
  return { email: String(row.Email) || null, phone: String(row.電話), otherChannels: String(row.其他聯絡管道), contactInfo: String(row.主要聯絡資訊) };
}

// ---------- 第一階段：寫入可確定的列 ----------

export interface PlanImportInput {
  /** 整理好的列（上傳的新列，或從封存區讀回來重新分類的列） */
  candidates: VendorCandidate[];
  /** 整理失敗的列（只有原文） */
  failed: SourceRow[];
  existing: ImportExistingVendor[];
  exactDuplicates: number;
  batch: StagingBatch;
}

export interface PlanImportResult {
  plan: ImportPlan;
  classification: Classification;
  summary: ImportSummary;
}

export function planImport(input: PlanImportInput): PlanImportResult {
  const { candidates, failed, existing, batch } = input;
  const classification = classifyRows(candidates, existing);
  const nextId = vendorIdFactory(existing);
  const plan: ImportPlan = { vendorsCreate: [], vendorsUpdate: [], stagingAppend: [], stagingUpdate: [] };

  function archive(row: { id: string; rowNumber: number; source: string; raw: Record<string, string>; stagingId?: string },
    candidate: VendorCandidate | null, outcome: StagingOutcome) {
    if (row.stagingId) plan.stagingUpdate.push({ stagingId: row.stagingId, changes: stagingChanges(candidate, outcome) });
    else plan.stagingAppend.push(newStagingRow(row, candidate, outcome, batch));
  }

  let noContact = 0;
  let stopContact = 0;
  for (const row of classification.direct) {
    const id = nextId();
    const vendor = candidateVendorRow(id, row, batch);
    plan.vendorsCreate.push(vendor);
    if (!hasAnyContact(contactOf(vendor))) noContact += 1;
    if (row.stopContact) stopContact += 1;
    archive(row, row, { kind: "written", vendorId: id });
  }
  const byId = new Map(candidates.map((row) => [row.id, row]));
  for (const group of classification.groups) {
    for (const rowId of group.rowIds) archive(byId.get(rowId)!, byId.get(rowId)!, { kind: "duplicate", groupCode: group.code });
  }
  for (const row of classification.noName) archive(row, row, { kind: "noName" });
  for (const row of failed) archive(row, null, { kind: "failed" });

  const duplicateRows = classification.groups.reduce((sum, group) => sum + group.rowIds.length, 0);
  const summary: ImportSummary = {
    totalRows: candidates.length + failed.length + input.exactDuplicates,
    vendorsCreated: plan.vendorsCreate.length,
    vendorsUpdated: 0,
    writtenRows: classification.direct.length,
    noContact,
    stopContact,
    duplicateGroups: classification.groups.length,
    duplicateRows,
    failedRows: failed.length,
    noNameRows: classification.noName.length,
    droppedRows: 0,
    exactDuplicates: input.exactDuplicates,
  };
  return { plan, classification, summary };
}

// ---------- 第二階段：疑似重複頁 ----------

/** 新增一家（不併進既有廠商） */
export const NEW_VENDOR = "new";

export type GroupDecision =
  | { kind: "skip" }
  /** target：併進哪一家既有廠商（ID），或 NEW_VENDOR；fields：不一致欄位選的值（沒給就用預設值） */
  | { kind: "merge"; target?: string; fields?: Partial<Record<MergeField, string>> }
  /** names：各列改成的名稱（同名的要先改名才能寫入，D-037）；留空＝這列不匯入 */
  | { kind: "separate"; names?: Record<string, string> };

export interface GroupBlocker {
  signature: string;
  code: string;
  message: string;
  /** 要改名的列 */
  rowIds?: string[];
}

export interface PlanDuplicatesInput {
  groups: DuplicateGroup[];
  /** 群組簽章 → 決定；沒給＝略過 */
  decisions: Record<string, GroupDecision>;
  candidates: VendorCandidate[];
  /** 廠商名單全部的既有廠商（檢查同名、算新 ID） */
  existing: ImportExistingVendor[];
  batch: StagingBatch;
}

export interface PlanDuplicatesResult {
  plan: ImportPlan;
  blockers: GroupBlocker[];
  summary: ImportSummary;
}

const MERGE_LABEL: Record<MergeField, string> = {
  廠商名稱: "名稱",
  Email: "Email",
  電話: "電話",
  主要聯絡方式: "聯絡方式",
  聯絡窗口: "窗口",
  窗口職稱: "職稱",
  產業類別: "產業類別",
};

function optionLabel(field: MergeField, value: string): string {
  if (field !== "主要聯絡方式") return value;
  const { method, info } = parseMethodValue(value);
  return info ? `${method}（${info}）` : method;
}

/** 合併後每個欄位用哪個值；還沒選的不一致欄位回傳在 missing */
export function resolveMerge(group: DuplicateGroup, rows: VendorCandidate[], target: ImportExistingVendor | null,
  chosen: Partial<Record<MergeField, string>> = {}) {
  const values: Partial<Record<MergeField, string>> = {};
  const unchosen: string[] = [];
  const missing: MergeField[] = [];
  const order = defaultOrder(rows, target ? [target] : []);
  for (const field of MERGE_FIELDS) {
    const conflict = group.conflicts.find((item) => item.field === field);
    let value: string | null = null;
    if (conflict) {
      const pick = chosen[field];
      value = pick && conflict.options.some((option) => option.value === pick) ? pick : conflict.defaultValue;
      if (!value) {
        missing.push(field);
        continue;
      }
      for (const option of conflict.options) {
        if (option.value === value) continue;
        // 名稱只差空白的不算另一個名稱
        if (field === "廠商名稱" && vendorNameKey(option.value) === vendorNameKey(value)) continue;
        const label = MERGE_LABEL[field];
        unchosen.push(`其他${/^[A-Za-z]/.test(label) ? " " : ""}${label}：${optionLabel(field, option.value)}`);
      }
    } else {
      for (const member of order) {
        const candidate = fieldValue(member, field);
        if (candidate) {
          value = candidate;
          break;
        }
      }
    }
    if (value) values[field] = value;
  }
  return { values, unchosen, missing };
}

export function planDuplicates(input: PlanDuplicatesInput): PlanDuplicatesResult {
  const { groups, decisions, candidates, existing, batch } = input;
  const byId = new Map(candidates.map((row) => [row.id, row]));
  const nextId = vendorIdFactory(existing);
  const plan: ImportPlan = { vendorsCreate: [], vendorsUpdate: [], stagingAppend: [], stagingUpdate: [] };
  const blockers: GroupBlocker[] = [];
  const takenNames = new Set(existing.map((vendor) => vendorNameKey(vendor.name)));
  const summary: ImportSummary = {
    totalRows: 0, vendorsCreated: 0, vendorsUpdated: 0, writtenRows: 0, noContact: 0, stopContact: 0,
    duplicateGroups: 0, duplicateRows: 0, failedRows: 0, noNameRows: 0, droppedRows: 0, exactDuplicates: 0,
  };

  const markWritten = (rows: VendorCandidate[], vendorId: string, mergeDecision: "merge" | "separate") => {
    for (const row of rows) {
      const stagingId = row.stagingId ?? stagingIdOf(batch.batchId, row.id);
      plan.stagingUpdate.push({ stagingId, changes: stagingChanges(row, { kind: "written", vendorId, mergeDecision }) });
    }
  };

  // 先檢查所有決定，有任何問題整批不寫
  type Planned = () => void;
  const steps: Planned[] = [];

  for (const group of groups) {
    const rows = group.rowIds.map((id) => byId.get(id)!);
    summary.totalRows += rows.length;
    const decision = decisions[group.signature] ?? { kind: "skip" };
    if (decision.kind === "skip") {
      summary.duplicateGroups += 1;
      summary.duplicateRows += rows.length;
      continue;
    }

    if (decision.kind === "separate") {
      const names = rows.map((row) => (decision.names?.[row.id] ?? row.vendorName ?? "").trim());
      // 名稱留空＝這列不匯入（全部留空也可以）；有名稱的列才檢查同名（D-037）
      const clash = rows.filter((row, i) => names[i] !== "" && (takenNames.has(vendorNameKey(names[i])) ||
        names.some((other, j) => j !== i && other !== "" && vendorNameKey(other) === vendorNameKey(names[i]))));
      if (clash.length > 0) {
        blockers.push({
          signature: group.signature,
          code: group.code,
          message: "選了「不同廠商」，但名稱跟廠商名單或同組其他列相同。請先改名（例如「全家（公館店）」）再寫入。",
          rowIds: clash.map((row) => row.id),
        });
        continue;
      }
      names.forEach((name) => name && takenNames.add(vendorNameKey(name)));
      steps.push(() => {
        rows.forEach((row, i) => {
          if (!names[i]) {
            const stagingId = row.stagingId ?? stagingIdOf(batch.batchId, row.id);
            plan.stagingUpdate.push({ stagingId, changes: stagingChanges(row, { kind: "dropped" }) });
            summary.droppedRows += 1;
            return;
          }
          const id = nextId();
          const vendor = candidateVendorRow(id, row, batch, names[i]);
          plan.vendorsCreate.push(vendor);
          summary.vendorsCreated += 1;
          if (!hasAnyContact(contactOf(vendor))) summary.noContact += 1;
          if (row.stopContact) summary.stopContact += 1;
          markWritten([row], id, "separate");
          summary.writtenRows += 1;
        });
      });
      continue;
    }

    // 合併
    const targetId = decision.target ?? (group.existing.length === 1 ? group.existing[0].id : group.existing.length === 0 ? NEW_VENDOR : undefined);
    const target = group.existing.find((vendor) => vendor.id === targetId) ?? null;
    if (targetId === undefined || (targetId !== NEW_VENDOR && !target)) {
      blockers.push({ signature: group.signature, code: group.code, message: "這組有好幾家廠商名單裡的廠商，請選要併進哪一家。" });
      continue;
    }
    const { values, unchosen, missing } = resolveMerge(group, rows, target, decision.fields);
    if (missing.length > 0) {
      blockers.push({
        signature: group.signature,
        code: group.code,
        message: `合併前請先選要用哪個值：${missing.map((field) => MERGE_LABEL[field]).join("、")}`,
      });
      continue;
    }
    const name = values.廠商名稱 ?? "";
    if (!target && takenNames.has(vendorNameKey(name))) {
      blockers.push({ signature: group.signature, code: group.code, message: `「${name}」跟廠商名單裡的廠商同名，請改選要併進的廠商，或改用別的名稱。` });
      continue;
    }
    if (!target) takenNames.add(vendorNameKey(name));
    // 同組其他既有廠商不會被改動

    steps.push(() => {
      const method = values.主要聯絡方式 ? parseMethodValue(values.主要聯絡方式) : null;
      const otherChannels = [...new Set([
        ...(target?.otherChannels ? [target.otherChannels] : []),
        ...rows.map((row) => row.otherChannels).filter(Boolean),
      ])].join("；");
      const contactNoteAdds = [...rows.map((row) => row.contactNote), ...unchosen];
      const noteAdds = rowNotes(rows);
      const stop = rows.some((row) => row.stopContact) || Boolean(target?.stopContact);

      if (target) {
        const changes: Partial<SheetRow<VendorColumn>> = {};
        const set = (column: VendorColumn, next: string | undefined, current: string | null) => {
          if (next !== undefined && next !== (current ?? "")) changes[column] = next;
        };
        set("廠商名稱", values.廠商名稱, target.name);
        set("Email", values.Email, target.email);
        set("電話", values.電話, target.phone);
        if (method) {
          set("主要聯絡方式", method.method, target.contactMethod);
          set("主要聯絡資訊", method.method === "Email" ? "" : method.info, target.contactInfo);
        }
        set("聯絡窗口", values.聯絡窗口, target.contactPerson);
        set("窗口職稱", values.窗口職稱, target.title);
        set("產業類別", values.產業類別, target.industry);
        set("其他聯絡管道", otherChannels, target.otherChannels);
        set("聯絡備註", appendNotes(target.contactNote, contactNoteAdds), target.contactNote);
        set("備註", appendNotes(target.notes, noteAdds), target.notes);
        // 停止聯絡只能從「否」改成「是」，不能反過來
        if (stop && !target.stopContact) changes.廠商主動要求停止聯絡 = "是";
        if (Object.keys(changes).length > 0) {
          changes.最後更新時間 = batch.createdAt;
          changes.最後更新人 = batch.createdBy;
          plan.vendorsUpdate.push({ vendorId: target.id, changes });
          summary.vendorsUpdated += 1;
          if (!hasAnyContact({
            email: String(changes.Email ?? target.email ?? "") || null,
            phone: String(changes.電話 ?? target.phone),
            otherChannels: String(changes.其他聯絡管道 ?? target.otherChannels ?? ""),
            contactInfo: String(changes.主要聯絡資訊 ?? target.contactInfo),
          })) summary.noContact += 1;
          if (stop) summary.stopContact += 1;
        }
        markWritten(rows, target.id, "merge");
      } else {
        const id = nextId();
        const vendor = newVendorRow(id, {
          name,
          email: values.Email ?? "",
          phone: values.電話 ?? "",
          method: method?.method ?? "",
          info: method?.info ?? "",
          person: values.聯絡窗口 ?? "",
          title: values.窗口職稱 ?? "",
          industry: values.產業類別 ?? "",
          other: otherChannels,
          contactNote: appendNotes("", contactNoteAdds),
          notes: appendNotes("", noteAdds),
          stop,
        }, batch);
        plan.vendorsCreate.push(vendor);
        summary.vendorsCreated += 1;
        if (!hasAnyContact(contactOf(vendor))) summary.noContact += 1;
        if (stop) summary.stopContact += 1;
        markWritten(rows, id, "merge");
      }
      summary.writtenRows += rows.length;
    });
  }

  if (blockers.length > 0) {
    return { plan: { vendorsCreate: [], vendorsUpdate: [], stagingAppend: [], stagingUpdate: [] }, blockers, summary };
  }
  for (const step of steps) step();
  return { plan, blockers, summary };
}

/** A、B 區「全部合併」「照預設全部合併」：只幫公關長把決定填好，按下去的仍是公關長 */
export function mergeAllInZone(groups: DuplicateGroup[], zone: "A" | "B", decisions: Record<string, GroupDecision>): Record<string, GroupDecision> {
  const next = { ...decisions };
  for (const group of groups) {
    if (group.zone === zone && group.existing.length <= 1) next[group.signature] = { kind: "merge" };
  }
  return next;
}
