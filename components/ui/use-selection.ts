"use client";

import { useCallback, useMemo, useState } from "react";

/** 表格勾選狀態。selectable 用來排除不能勾的列（例如停止聯絡）。 */
export function useSelection<T extends string>(allIds: readonly T[], selectable: (id: T) => boolean = () => true) {
  const [selected, setSelected] = useState<Set<T>>(() => new Set());
  const eligible = useMemo(() => allIds.filter(selectable), [allIds, selectable]);
  const visibleSelected = useMemo(() => eligible.filter((id) => selected.has(id)), [eligible, selected]);
  const toggle = useCallback((id: T) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleAll = useCallback(() => {
    setSelected((prev) => (eligible.every((id) => prev.has(id)) ? new Set() : new Set(eligible)));
  }, [eligible]);
  const clear = useCallback(() => setSelected(new Set()), []);
  return {
    selected: visibleSelected,
    has: (id: T) => selected.has(id),
    toggle,
    toggleAll,
    clear,
    allChecked: eligible.length > 0 && visibleSelected.length === eligible.length,
    someChecked: visibleSelected.length > 0 && visibleSelected.length < eligible.length,
  };
}
