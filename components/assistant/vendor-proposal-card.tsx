"use client";

// 新廠商提案確認卡（D-034 提案、D-023 疑似重複）。
// 左右比對「組員提案」和「疑似重複的既有廠商」，看起來一樣的欄位用橘色標出。
// 是不是同一家由公關長決定，系統不自動合併。按鈕只呼叫 onDecide，不寫進資料庫。

import { Button, Callout, Card, cn } from "@/components/ui";

export interface VendorProposalFields {
  name: string;
  email: string;
  contactName: string;
}

export type ProposalDecision = "returned" | "merged" | "added";
export type ProposalStatus = "open" | ProposalDecision;

export interface VendorProposalCardProps {
  proposedBy: string;
  activityName: string;
  proposed: VendorProposalFields;
  existing?: VendorProposalFields & { history: string };
  /** 哪些欄位要標出來 */
  highlight: { email: boolean; name: boolean };
  status: ProposalStatus;
  onDecide: (decision: ProposalDecision) => void;
  demo?: boolean;
}

const MATCH = "bg-orange-bg text-orange-fg font-medium";

const DONE_TEXT: Record<ProposalDecision, string> = {
  returned: "已退回提案",
  merged: "已併入既有廠商，不新增一筆",
  added: "已確認新增廠商",
};

export default function VendorProposalCard({
  proposedBy, activityName, proposed, existing, highlight, status, onDecide, demo = false,
}: VendorProposalCardProps) {
  const rows: { label: string; a: string; b?: string; match: boolean }[] = [
    { label: "名稱", a: proposed.name, b: existing?.name, match: Boolean(existing) && highlight.name },
    { label: "Email", a: proposed.email, b: existing?.email, match: Boolean(existing) && highlight.email },
    { label: "聯絡人", a: proposed.contactName, b: existing?.contactName, match: false },
  ];

  return (
    <Card className="overflow-hidden text-table">
      <div className="border-b border-border px-4 py-2.5">
        <span className="font-medium text-text">{proposedBy}</span>
        <span className="text-text-muted"> 提案・{activityName}</span>
      </div>

      <div className="flex flex-col gap-3 px-4 py-3">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="text-caption text-text-muted">
                <th scope="col" className="w-14 py-1.5 font-normal"><span className="sr-only">欄位</span></th>
                <th scope="col" className="py-1.5 pr-2 font-medium">組員提案</th>
                {existing && <th scope="col" className="py-1.5 font-medium">既有廠商</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-t border-border align-top">
                  <th scope="row" className="py-1.5 font-normal text-text-muted">{row.label}</th>
                  <td className="py-1.5 pr-2 break-all text-text">
                    <span className={cn("rounded px-1", row.match && MATCH)}>{row.a}</span>
                  </td>
                  {existing && (
                    <td className="py-1.5 break-all text-text">
                      <span className={cn("rounded px-1", row.match && MATCH)}>{row.b}</span>
                    </td>
                  )}
                </tr>
              ))}
              {existing && (
                <tr className="border-t border-border align-top">
                  <th scope="row" className="py-1.5 font-normal text-text-muted">紀錄</th>
                  <td className="py-1.5 pr-2 text-text-muted">（新提案）</td>
                  <td className="py-1.5 text-text">{existing.history}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {existing ? (
          <p className="text-caption text-orange-fg">
            橘色是看起來一樣的地方{highlight.email && "（Email 網域相同）"}{highlight.name && "（名稱相似）"}。系統不會自動合併，請你判斷。
          </p>
        ) : (
          <p className="text-caption text-text-muted">沒有找到疑似重複的既有廠商。</p>
        )}

        {status !== "open" && (
          <Callout tone="success">{DONE_TEXT[status]}{demo && "（沒有存檔）"}</Callout>
        )}
      </div>

      {status === "open" && (
        <div className="flex flex-wrap gap-2 border-t border-border bg-surface px-4 py-2.5">
          <Button variant="primary" size="sm" onClick={() => onDecide("added")}>
            確認新增
          </Button>
          {existing && (
            <Button variant="secondary" size="sm" onClick={() => onDecide("merged")}>
              是同一家（併入既有）
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => onDecide("returned")}>
            退回
          </Button>
        </div>
      )}
    </Card>
  );
}
