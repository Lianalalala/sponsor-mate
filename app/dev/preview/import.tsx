"use client";

import { useState } from "react";

import { IconImport, StatusChip, Stepper, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Tabs } from "@/components/ui/client";
import { etaText } from "@/lib/import/batches";

import type { GroupDecision } from "@/lib/import/vendor-plan";

import BatchStatusCard from "../../(app)/import/batch-status-card";
import DuplicateStep from "../../(app)/import/duplicate-step";
import ImportTabs from "../../(app)/import/import-tabs";
import MappingStep from "../../(app)/import/mapping-step";
import { WaitView } from "../../(app)/import/progress-views";

import { DUP_GROUPS, IMPORT_HISTORY, SHEET, SHEET_113, SHEET_EXAMPLE } from "./data";
import { PreviewSection, Screen } from "./frame";
import { usePreviewNotice } from "./guard";

// 匯入（M3–M5、GOAL-FIX F1／F2、12/16 下午 G1）：狀態卡（BatchStatusCard）、單頁確認欄位（MappingStep）、等待頁（WaitView）、
// 疑似重複頁（DuplicateStep：Email 相同、名稱不同的組；「不同廠商」名稱留空＝不匯入；送出失敗時決定還在）、
// 分頁外框（ImportTabs）都是真正的元件，按鈕換成「預覽頁不會寫入」。紀錄分頁的表格沒有匯出，這裡照 import-tabs.tsx 的樣式畫靜態版本。

const STEPS = [{ label: "上傳檔案" }, { label: "確認欄位" }, { label: "整理" }, { label: "完成" }];
const STEPS_WITH_DUP = [{ label: "上傳檔案" }, { label: "確認欄位" }, { label: "整理" }, { label: "疑似重複" }, { label: "完成" }];

/** 預設：Email 相同的那組選「不同廠商」、甜點盒那列名稱留空（不匯入） */
function initialDecisions(): Record<string, GroupDecision> {
  const emailGroup = DUP_GROUPS.find((g) => g.evidence[0]?.startsWith("Email 相同"));
  if (!emailGroup) return {};
  const dropped = emailGroup.rows.find((row) => row.vendorName === "甜點盒");
  return { [emailGroup.signature]: { kind: "separate", names: dropped ? { [dropped.id]: "" } : {} } };
}

function DuplicatePreview({ onAction }: { onAction: () => void }) {
  const [decisions, setDecisions] = useState(initialDecisions);
  return (
    <DuplicateStep
      groups={DUP_GROUPS}
      blockers={[]}
      error="「不同廠商」填的名稱最多 300 個字，也不能有換行。請修改後再按寫入，已經選好的決定都還在。"
      decisions={decisions}
      onDecisionsChange={setDecisions}
      onSubmit={onAction}
      onSkip={onAction}
      onBack={onAction}
    />
  );
}
const DEMO_BATCH = "IMP-20261216-101500";
const STATUS_TEXT = {
  title: "上一批匯入中斷了（2026/12/16 10:15，396 列）",
  body: "資料可能只寫進一部分，也可能還沒寫進去，系統先暫停匯入，避免同一份資料寫兩次。按「核對這一批」，系統會重新讀社團資料庫，告訴你實際寫進去多少、下一步可以怎麼做。",
};

function HistoryPreview() {
  return (
    <div>
      <Tabs
        label="匯入舊資料（紀錄）"
        idPrefix="preview-import-history"
        items={[{ id: "import", label: "匯入" }, { id: "history", label: "紀錄", count: IMPORT_HISTORY.length }]}
        value="history"
      />
      <Table className="mt-4">
        <THead>
          <tr>
            <Th>時間</Th>
            <Th>檔名</Th>
            <Th>匯入者</Th>
            <Th className="text-right">列數</Th>
            <Th className="text-right">新增廠商</Th>
            <Th className="text-right">留在封存區</Th>
            <Th>狀態</Th>
          </tr>
        </THead>
        <TBody>
          {IMPORT_HISTORY.map((row) => (
            <Tr key={row.batchId}>
              <Td className="whitespace-nowrap tabular-nums text-text-muted">{row.createdAt}</Td>
              <Td className="max-w-64 truncate font-medium">{row.source}</Td>
              <Td>{row.requester}</Td>
              <Td className="text-right tabular-nums">{row.rows}</Td>
              <Td className="text-right tabular-nums">{row.created}</Td>
              <Td className="text-right tabular-nums">{row.archived}</Td>
              <Td><StatusChip status={row.status} /></Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

export default function ImportSection() {
  const notice = usePreviewNotice();
  return (
    <PreviewSection id="import" title="匯入舊資料" description="中斷批次的狀態卡（核對這一批）、一頁確認全部欄位、整理中的等待頁、疑似重複頁、匯入紀錄分頁。">
      <Screen label="有中斷的批次：上方狀態卡，下面照樣可以看紀錄、可以按「核對這一批」" title="匯入舊資料" icon={<IconImport />}>
        <ImportTabs history={IMPORT_HISTORY} status={<BatchStatusCard batchId={DEMO_BATCH} {...STATUS_TEXT} demo={{ outcome: { kind: "idle" }, onAction: notice }} />}>
          <p className="mt-6 text-table text-text-muted">先處理上方這一批，核對完就可以繼續匯入。你仍然可以在「紀錄」分頁查看之前的匯入。</p>
        </ImportTabs>
      </Screen>

      <div className="grid gap-6 xl:grid-cols-3">
        <Screen label="核對結果：沒寫入" title="匯入舊資料" icon={<IconImport />}>
          <BatchStatusCard batchId={DEMO_BATCH} {...STATUS_TEXT} demo={{ outcome: { kind: "none" }, onAction: notice }} />
        </Screen>
        <Screen label="核對結果：全部寫入" title="匯入舊資料" icon={<IconImport />}>
          <BatchStatusCard batchId={DEMO_BATCH} {...STATUS_TEXT} demo={{ outcome: { kind: "all", vendors: 128 }, onAction: notice }} />
        </Screen>
        <Screen label="核對結果：部分寫入" title="匯入舊資料" icon={<IconImport />}>
          <BatchStatusCard batchId={DEMO_BATCH} {...STATUS_TEXT} demo={{ outcome: { kind: "partial", vendors: 54, staging: 150, rowCount: 396, canResume: true }, onAction: notice }} />
        </Screen>
      </div>

      <Screen label="第 2 步：確認欄位只有一頁（2 個分頁欄位相同合成一組；example 分頁預設不勾）" title="匯入舊資料" icon={<IconImport />}>
        <Stepper steps={STEPS} current={1} />
        <MappingStep sheets={[SHEET, SHEET_113, SHEET_EXAMPLE]} onConfirm={notice} onBack={notice} />
      </Screen>

      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label="第 3 步：整理中（不顯示批次；還沒寫入可以取消）" title="匯入舊資料" icon={<IconImport />}>
          <Stepper steps={STEPS} current={2} />
          <WaitView
            title="正在整理 396 列舊資料"
            firstStep="讀取檔案"
            phase="wash"
            progress={{ doneRows: 150, totalRows: 396 }}
            eta={etaText(95_000)}
            write={null}
            onCancel={notice}
          />
        </Screen>

        <Screen label="紀錄分頁" title="匯入舊資料" icon={<IconImport />}>
          <HistoryPreview />
        </Screen>
      </div>

      <Screen label="第 4 步：疑似重複（Email 相同、名稱不同的列自成一組；「不同廠商」名稱留空＝不匯入；送出失敗時決定還在）" title="匯入舊資料" icon={<IconImport />}>
        <Stepper steps={STEPS_WITH_DUP} current={3} />
        <DuplicatePreview onAction={notice} />
      </Screen>
    </PreviewSection>
  );
}
