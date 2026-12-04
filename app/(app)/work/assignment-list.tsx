"use client";

import { ACTION_LABEL, type Activity, type Assignment, type Vendor } from "@/lib/member-page/types";
import { groupByActivity, type AssignmentRow } from "@/lib/member-page/view";

import type { RunAction } from "./member-workspace";

function nextStepLabel(row: AssignmentRow): string {
  if (!row.nextStep) return "";
  if (row.nextStep === "followup" && row.daysSinceLastSent !== null) {
    return `${ACTION_LABEL.followup}（${row.daysSinceLastSent} 天）`;
  }
  return ACTION_LABEL[row.nextStep];
}

export default function AssignmentList({
  activities,
  vendors,
  assignments,
  onAction,
}: {
  activities: Activity[];
  vendors: Vendor[];
  assignments: Assignment[];
  onAction: RunAction;
}) {
  const groups = groupByActivity(activities, vendors, assignments);

  return (
    <section aria-labelledby="vendor-heading" className="flex flex-col gap-5 rounded-xl border border-[#E3E6EA] bg-white px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="vendor-heading" className="text-lg font-bold">我負責的活動與廠商</h2>
        {/* D-034：新增廠商預設關閉，公關長開放後才能用；組員提案流程之後做 */}
        <button
          type="button"
          disabled
          title="公關長開放後才能新增"
          className="min-h-10 cursor-not-allowed rounded-lg border border-[#E3E6EA] bg-[#F6F7F9] px-3.5 text-[#8A929C]"
        >
          ＋ 新增廠商
        </button>
      </div>

      {groups.length === 0 && <p className="text-[#5B6470]">目前沒有分配給你的廠商。</p>}

      {groups.map((group) => (
        <div key={group.activity.id}>
          <div className="flex flex-wrap items-baseline gap-3 border-b-2 border-[#1B1F24] pb-2">
            <h3 className="text-base font-bold">{group.activity.name}</h3>
            <span className="text-[13px] text-[#5B6470]">
              {group.rows.length} 家廠商・已聯絡 {group.contactedCount} 家
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse">
              <thead>
                <tr className="text-left text-xs text-[#5B6470]">
                  <th scope="col" className="w-[28%] py-2 pr-3 font-medium">廠商</th>
                  <th scope="col" className="w-[26%] px-3 py-2 font-medium">聯絡狀態</th>
                  <th scope="col" className="w-[12%] px-3 py-2 font-medium">已聯絡</th>
                  <th scope="col" className="py-2 pl-3 font-medium">下一步</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.vendorId} className="border-t border-[#F0F1F3]">
                    <td className="py-2.5 pr-3 font-semibold">{row.vendor.name}</td>
                    <td className="px-3 py-2.5">{row.status}</td>
                    <td className="px-3 py-2.5">{row.contactCount} 次</td>
                    <td className="py-1.5 pl-3">
                      {row.nextStep ? (
                        <button
                          type="button"
                          onClick={() => onAction(row.nextStep!, row.vendorId, row.activityId)}
                          className="min-h-9 rounded-lg border border-[#BCC8EE] bg-[#EEF2FC] px-3 font-medium text-[#24439E] hover:border-[#2952CC]"
                        >
                          {nextStepLabel(row)}
                        </button>
                      ) : (
                        <span className="text-[#5B6470]">{row.nextStepNote ?? "—"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
