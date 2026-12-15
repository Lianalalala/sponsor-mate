"use client";

import { Button, IconPlus } from "@/components/ui";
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
    <section aria-labelledby="vendor-heading" className="flex flex-col rounded-card border border-border bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 id="vendor-heading" className="text-body font-semibold text-text">我負責的活動與廠商</h2>
        {/* D-034：新增廠商預設關閉，公關長開放後才能用；組員提案流程之後做 */}
        <Button variant="secondary" size="sm" icon={<IconPlus size={12} />} disabled title="公關長開放後才能新增">
          新增廠商
        </Button>
      </div>

      {groups.length === 0 && <p className="px-4 py-6 text-table text-text-muted">目前沒有分配給你的廠商。</p>}

      {groups.map((group) => (
        <div key={group.activity.id} className="px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-3 pb-2">
            <h3 className="text-body font-semibold text-text">{group.activity.name}</h3>
            <span className="text-table text-text-muted tabular-nums">
              {group.rows.length} 家廠商・已聯絡 {group.contactedCount} 家
            </span>
          </div>
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="w-full min-w-[520px] border-collapse text-table">
              <thead className="bg-surface">
                <tr className="text-left text-caption text-text-muted">
                  <th scope="col" className="w-[28%] px-3 py-2 font-medium">廠商</th>
                  <th scope="col" className="w-[26%] px-3 py-2 font-medium">聯絡狀態</th>
                  <th scope="col" className="w-[12%] px-3 py-2 font-medium">已聯絡</th>
                  <th scope="col" className="px-3 py-2 font-medium">下一步</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.vendorId} className="h-9 border-t border-border text-text">
                    <td className="px-3 py-1.5 font-medium">{row.vendor.name}</td>
                    <td className="px-3 py-1.5">{row.status}</td>
                    <td className="px-3 py-1.5 tabular-nums">{row.contactCount} 次</td>
                    <td className="px-3 py-1.5">
                      {row.nextStep ? (
                        <Button variant="secondary" size="sm" onClick={() => onAction(row.nextStep!, row.vendorId, row.activityId)}>
                          {nextStepLabel(row)}
                        </Button>
                      ) : (
                        <span className="text-text-muted">{row.nextStepNote ?? "—"}</span>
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
