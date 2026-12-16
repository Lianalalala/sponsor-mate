// 疑似重複頁的一鍵處理（M3）。純函式；寫入前伺服器還會用廠商名單最新內容重算、再檢查一次同名（D-037）。
//
// 「全部當成不同廠商」：每一組都選「不同廠商」。名稱跟同組其他列或廠商名單既有廠商相同的列，
// 先幫忙填好「名稱（2）」這種不重複的名稱，公關長可以在畫面上改；不會自動合併（D-041）。

import { vendorNameKey } from "../washing/duplicates.ts";
import type { DuplicateGroup } from "./classify.ts";
import type { GroupDecision } from "./vendor-plan.ts";
import type { VendorCandidate } from "./vendor-row.ts";

/** 「不同廠商」改的名稱上限（伺服器 lib/import/commit.ts 用同一個數字檢查）；空白＝這列不匯入 */
export const MAX_NAME_LENGTH = 300;

export type GroupWithRows = Pick<DuplicateGroup, "signature" | "existing"> & {
  rows: Pick<VendorCandidate, "id" | "vendorName">[];
};

/** 每組都選「不同廠商」，重複的名稱先填好不重複的版本 */
export function separateAll(groups: readonly GroupWithRows[]): Record<string, GroupDecision> {
  const taken = new Set<string>();
  for (const group of groups) for (const vendor of group.existing) taken.add(vendorNameKey(vendor.name));
  const decisions: Record<string, GroupDecision> = {};
  for (const group of groups) {
    const names: Record<string, string> = {};
    for (const row of group.rows) {
      const base = (row.vendorName ?? "").trim();
      let name = base;
      for (let n = 2; base && taken.has(vendorNameKey(name)); n++) name = `${base}（${n}）`;
      if (name) taken.add(vendorNameKey(name));
      names[row.id] = name;
    }
    decisions[group.signature] = { kind: "separate", names };
  }
  return decisions;
}
