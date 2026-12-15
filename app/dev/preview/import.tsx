"use client";

import { IconImport, StatusChip, Stepper, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Tabs } from "@/components/ui/client";
import { etaText } from "@/lib/import/batches";

import ImportTabs from "../../(app)/import/import-tabs";
import MappingStep from "../../(app)/import/mapping-step";
import { WaitView } from "../../(app)/import/progress-views";

import { IMPORT_HISTORY, SHEET } from "./data";
import { PreviewSection, Screen } from "./frame";
import { usePreviewNotice } from "./guard";

// 匯入（M3–M5）：欄位對應（MappingStep）、等待頁（WaitView）、分頁外框（ImportTabs）都是真正的元件，
// 確認／換檔案的 callback 換成「預覽頁不會寫入」。紀錄分頁的表格沒有匯出，這裡照 import-tabs.tsx 的樣式畫靜態版本。

const STEPS = [{ label: "上傳檔案" }, { label: "確認欄位" }, { label: "整理" }, { label: "疑似重複" }, { label: "完成" }];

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
    <PreviewSection id="import" title="匯入舊資料" description="欄位對應只剩三列、整理中的等待頁、匯入紀錄分頁。">
      <Screen label="第 2 步：欄位對應（以目標欄位為主，其他 8 欄自動封存）" title="匯入舊資料" icon={<IconImport />}>
        <ImportTabs history={IMPORT_HISTORY} notice={null}>
          <Stepper steps={STEPS} current={1} />
          <MappingStep sheet={SHEET} index={0} total={1} onConfirm={notice} onCancel={notice} />
        </ImportTabs>
      </Screen>

      <div className="grid gap-6 xl:grid-cols-2">
        <Screen label="第 3 步：整理中（每批 50 列）" title="匯入舊資料" icon={<IconImport />}>
          <Stepper steps={STEPS} current={2} />
          <WaitView
            title="正在整理「歷屆廠商名單.xlsx」"
            firstStep="讀取檔案"
            phase="wash"
            progress={{ doneRows: 150, totalRows: 396, doneBatches: 3, totalBatches: 8 }}
            eta={etaText(95_000)}
            write={null}
          />
        </Screen>

        <Screen label="紀錄分頁" title="匯入舊資料" icon={<IconImport />}>
          <HistoryPreview />
        </Screen>
      </div>
    </PreviewSection>
  );
}
