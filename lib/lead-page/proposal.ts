// 新廠商提案和既有廠商的比對（D-023）：只負責把「看起來一樣」的欄位標出來給公關長看，
// 是不是同一家由公關長決定，系統不自動合併。

import type { VendorFields } from "./types.ts";

export interface ProposalMatch {
  /** Email 網域相同（例如都是 @rian.example） */
  sameEmailDomain: boolean;
  /** 名稱相似：一方包含另一方，或開頭兩個字相同 */
  similarName: boolean;
}

function emailDomain(email: string): string {
  return email.split("@")[1]?.trim().toLowerCase() ?? "";
}

function normalizeName(name: string): string {
  return name.replace(/\s+/g, "").toLowerCase();
}

export function compareVendors(proposed: VendorFields, existing: VendorFields): ProposalMatch {
  const domainA = emailDomain(proposed.email);
  const nameA = normalizeName(proposed.name);
  const nameB = normalizeName(existing.name);
  return {
    sameEmailDomain: domainA !== "" && domainA === emailDomain(existing.email),
    similarName:
      nameA.includes(nameB) || nameB.includes(nameA) ||
      (nameA.length >= 2 && nameA.slice(0, 2) === nameB.slice(0, 2)),
  };
}
