// 活動頁「招商進度」（M12，P2）：每個活動一條堆疊進度條（未分配／已分配／已寄出的家數）。
// 純函式，輸入都是一般陣列，方便測試；資料從哪裡來由呼叫端決定
// （寄出：Neon 的寄信紀錄；分配：B 線的 vendor_assignment，M13 合併後接上；未分配：該活動的候選廠商）。
//
// 規則：同一家廠商在同一個活動只算一次，狀態取最前面的那一個：已寄出 > 已分配 > 未分配。

export interface EventVendorLink {
  eventId: string;
  vendorId: string;
}

export interface EventProgress {
  eventId: string;
  unassigned: number;
  assigned: number;
  sent: number;
  total: number;
}

export interface EventProgressInput {
  eventIds: string[];
  /** 這個活動要聯絡的廠商（還沒分配也算）；沒有這份資料時傳空陣列 */
  candidates?: EventVendorLink[];
  /** 已分配給某位成員 */
  assignments?: EventVendorLink[];
  /** 已寄出邀約信 */
  sent?: EventVendorLink[];
}

export function aggregateEventProgress({ eventIds, candidates = [], assignments = [], sent = [] }: EventProgressInput): EventProgress[] {
  const status = new Map<string, Map<string, 0 | 1 | 2>>();
  for (const id of eventIds) status.set(id, new Map());
  const mark = (links: EventVendorLink[], level: 0 | 1 | 2) => {
    for (const { eventId, vendorId } of links) {
      const vendors = status.get(eventId);
      const key = vendorId.trim();
      if (!vendors || !key) continue; // 不在清單上的活動、空白廠商 ID 不算
      vendors.set(key, Math.max(vendors.get(key) ?? 0, level) as 0 | 1 | 2);
    }
  };
  mark(candidates, 0);
  mark(assignments, 1);
  mark(sent, 2);
  return eventIds.map((eventId) => {
    const counts = [0, 0, 0];
    for (const level of status.get(eventId)!.values()) counts[level]++;
    return { eventId, unassigned: counts[0], assigned: counts[1], sent: counts[2], total: counts[0] + counts[1] + counts[2] };
  });
}

/** 有任何一個活動有資料才顯示進度條；全部是 0 就整塊不顯示 */
export function hasAnyProgress(rows: EventProgress[]): boolean {
  return rows.some((r) => r.total > 0);
}
