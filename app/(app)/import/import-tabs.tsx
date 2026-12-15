"use client";

// /import 的兩個分頁（M5）：「匯入」放匯入流程，「紀錄」列出這個社團的匯入批次（資料來自 import_batch，伺服器端讀好傳進來）。

import { useState, type ReactNode } from "react";

import { Button, Callout, EmptyState, IconImport, StatusChip, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { Tabs } from "@/components/ui/client";
import type { ImportHistoryRow } from "@/lib/import/history";

type Tab = "import" | "history";

function HistoryTable({ rows, onStart }: { rows: ImportHistoryRow[]; onStart: () => void }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        className="mt-4 rounded-card border border-border"
        icon={<IconImport />}
        title="還沒有匯入紀錄"
        description="匯入舊資料後，每一批的結果會記在這裡。"
        action={<Button variant="primary" onClick={onStart}>匯入舊資料</Button>}
      />
    );
  }
  return (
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
        {rows.map((row) => (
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
  );
}

export default function ImportTabs({
  history,
  notice,
  children,
}: {
  /** null＝讀不到紀錄 */
  history: ImportHistoryRow[] | null;
  /** 有寫入中／待核對的批次時的提醒 */
  notice: { title: string; body: string } | null;
  children: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("import");
  return (
    <div>
      <Tabs<Tab>
        label="匯入舊資料"
        idPrefix="import"
        items={[
          { id: "import", label: "匯入" },
          { id: "history", label: "紀錄", ...(history ? { count: history.length } : {}) },
        ]}
        value={tab}
        onChange={setTab}
      />
      {notice && (
        <Callout tone="warning" className="mt-4" title={notice.title}>
          <p>{notice.body}</p>
        </Callout>
      )}
      <div role="tabpanel" id="import-panel-import" aria-labelledby="import-tab-import" hidden={tab !== "import"} className="mt-4">
        {children}
      </div>
      <div role="tabpanel" id="import-panel-history" aria-labelledby="import-tab-history" hidden={tab !== "history"}>
        {history ? (
          <HistoryTable rows={history} onStart={() => setTab("import")} />
        ) : (
          <Callout tone="error" className="mt-4">暫時讀不到匯入紀錄，請稍後重新整理。</Callout>
        )}
      </div>
    </div>
  );
}
