"use client";

// 新廠商提案確認卡（D-034 提案、D-023 疑似重複）。
// 左右比對「組員提案」和「疑似重複的既有廠商」，看起來一樣的欄位用橘色標出。
// 是不是同一家由公關長決定，系統不自動合併。按鈕只呼叫 onDecide，不寫進資料庫。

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

const MATCH = "bg-[#FFF1E6] text-[#9A3412] font-medium";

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
    <div className="flex flex-col gap-2.5 rounded-xl border border-[#C9CED6] bg-[#FBFBFC] p-4 text-[13px]">
      <p>
        <span className="font-semibold">{proposedBy}</span>
        <span className="text-[#5B6470]"> 提案・{activityName}</span>
      </p>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-xs text-[#5B6470]">
              <th scope="col" className="w-14 py-1.5 font-normal"><span className="sr-only">欄位</span></th>
              <th scope="col" className="py-1.5 pr-2 font-semibold">組員提案</th>
              {existing && <th scope="col" className="py-1.5 font-semibold">既有廠商</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-[#E3E6EA] align-top">
                <th scope="row" className="py-1.5 font-normal text-[#5B6470]">{row.label}</th>
                <td className="py-1.5 pr-2 break-all">
                  <span className={`rounded px-1 ${row.match ? MATCH : ""}`}>{row.a}</span>
                </td>
                {existing && (
                  <td className="py-1.5 break-all">
                    <span className={`rounded px-1 ${row.match ? MATCH : ""}`}>{row.b}</span>
                  </td>
                )}
              </tr>
            ))}
            {existing && (
              <tr className="border-t border-[#E3E6EA] align-top">
                <th scope="row" className="py-1.5 font-normal text-[#5B6470]">紀錄</th>
                <td className="py-1.5 pr-2 text-[#5B6470]">（新提案）</td>
                <td className="py-1.5">{existing.history}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {existing ? (
        <p className="text-xs text-[#9A3412]">
          橘色是看起來一樣的地方{highlight.email && "（Email 網域相同）"}{highlight.name && "（名稱相似）"}。系統不會自動合併，請你判斷。
        </p>
      ) : (
        <p className="text-xs text-[#5B6470]">沒有找到疑似重複的既有廠商。</p>
      )}

      {status !== "open" && (
        <p role="status" className="rounded-lg bg-[#E7F5EC] px-3 py-2 text-[#1E6B3A]">
          {DONE_TEXT[status]}{demo && "（示意：沒有存檔）"}
        </p>
      )}

      {status === "open" && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onDecide("returned")}
            className="min-h-10 rounded-lg border border-[#C9CED6] bg-white px-3.5 font-medium hover:border-[#2952CC]"
          >
            退回
          </button>
          {existing && (
            <button
              type="button"
              onClick={() => onDecide("merged")}
              className="min-h-10 rounded-lg border border-[#C9CED6] bg-white px-3.5 font-medium hover:border-[#2952CC]"
            >
              是同一家（併入既有）
            </button>
          )}
          <button
            type="button"
            onClick={() => onDecide("added")}
            className="min-h-10 rounded-lg bg-[#2952CC] px-3.5 font-semibold text-white hover:bg-[#1D3C99]"
          >
            確認新增
          </button>
        </div>
      )}
    </div>
  );
}
