// 平均分配廠商（M7）：程式算好方案，Agent 只負責顯示成確認卡（可計算的規則不交給 AI）。純函式。
//
// 規則：
//   ・要求停止聯絡的廠商一律排除；已經分配過的廠商不重分（只分還沒分配的）
//   ・廠商依傳入順序（試算表順序）切成連續的幾段，每人 floor(n/k) 家；
//     除不盡時，多出來的 n % k 家依「人員順序」由前面的人各多拿 1 家
//   ・人員依傳入順序，email 一律小寫、重複的只算一次；沒有人可以分時不分配任何廠商

export interface SplitVendor {
  id: string;
  name: string;
  stopContact: boolean;
}

export interface SplitGroup {
  assigneeEmail: string;
  vendorIds: string[];
}

export interface SplitResult {
  groups: SplitGroup[];
  excluded: { id: string; name: string; reason: "stop_contact" | "already_assigned" }[];
  /** 沒有人可以分時，這些廠商維持未分配 */
  leftover: string[];
}

export function evenSplit(
  vendors: readonly SplitVendor[],
  assignees: readonly string[],
  alreadyAssigned: ReadonlySet<string> = new Set(),
): SplitResult {
  const people: string[] = [];
  for (const raw of assignees) {
    const email = raw.trim().toLowerCase();
    if (email && !people.includes(email)) people.push(email);
  }
  const excluded: SplitResult["excluded"] = [];
  const eligible: string[] = [];
  const seen = new Set<string>();
  for (const v of vendors) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    if (v.stopContact) excluded.push({ id: v.id, name: v.name, reason: "stop_contact" });
    else if (alreadyAssigned.has(v.id)) excluded.push({ id: v.id, name: v.name, reason: "already_assigned" });
    else eligible.push(v.id);
  }
  if (people.length === 0) return { groups: [], excluded, leftover: eligible };

  const base = Math.floor(eligible.length / people.length);
  const extra = eligible.length % people.length;
  const groups: SplitGroup[] = [];
  let cursor = 0;
  people.forEach((assigneeEmail, index) => {
    const size = base + (index < extra ? 1 : 0);
    groups.push({ assigneeEmail, vendorIds: eligible.slice(cursor, cursor + size) });
    cursor += size;
  });
  return { groups, excluded, leftover: [] };
}
