"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition, type ReactNode } from "react";

import { useAssign } from "@/components/assistant/use-assign";
import {
  Avatar, BulkActionBar, Button, ButtonLink, Callout, checkCellClass, EmptyState, IconAlert, IconSearch, IconSparkle, IconVendor, Input,
  PageBody, PageHeader, Person, Select, StatusChip, Table, TBody, Td, Th, THead, Tr,
} from "@/components/ui";
import { Checkbox, DetailRow, DropdownMenu, FilterChips, SidePanel, startRouteProgress, useSelection } from "@/components/ui/client";
import { filterVendorRows, type VendorFilter, type VendorRow } from "@/lib/assignments/vendor-rows";
import { draftRequest } from "@/lib/tasks/ask";

// 廠商頁（M7，參考 Attio 的 Companies 表格）：選活動 → 看每家廠商在這個活動的負責人與狀態。
// 公關長：勾選多列 → 底部批次操作列「分配給〔成員〕」（含「我自己」）；要求停止聯絡的列不能勾。
// 組員：只能看；只有分配給自己的廠商有「請 Agent 擬稿」。寫入一律由伺服器再檢查（/api/assignments）。

export interface VendorsTableProps {
  rows: VendorRow[];
  events: { id: string; name: string }[];
  eventId: string | null;
  members: { email: string; name: string }[];
  me: string;
  role: "pr_lead" | "member";
  /** 頁首右側的「新增廠商」（公關長） */
  addButton?: ReactNode;
  initialSelectedId?: string;
  /** 網址 ?filter=unassigned 等（從待辦「到廠商頁」帶過來） */
  initialFilter?: string;
}

const FILTERS: { id: VendorFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "unassigned", label: "未分配" },
  { id: "mine", label: "分配給我" },
  { id: "assigned", label: "已分配" },
  { id: "draft", label: "草稿待確認" },
  { id: "in_review", label: "已送審" },
  { id: "sent", label: "已寄出" },
];

const dateFormat = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric" });

export default function VendorsTable({ rows, events, eventId, members, me, role, addButton, initialSelectedId, initialFilter }: VendorsTableProps) {
  const router = useRouter();
  // F3：換活動時目前列表留著、選單停用並顯示載入中，等新的一頁準備好再換
  const [switching, startSwitching] = useTransition();
  const [filter, setFilter] = useState<VendorFilter>(() => FILTERS.find((f) => f.id === initialFilter)?.id ?? "all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(initialSelectedId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isLead = role === "pr_lead";
  const nameOf = useCallback((email: string | null) => (email ? members.find((m) => m.email === email)?.name ?? email : ""), [members]);
  const eventName = events.find((e) => e.id === eventId)?.name ?? "";

  const visible = useMemo(() => filterVendorRows(rows, filter, me, query), [rows, filter, me, query]);
  const visibleIds = useMemo(() => visible.map((r) => r.id), [visible]);
  const stopIds = useMemo(() => new Set(rows.filter((r) => r.stopContact).map((r) => r.id)), [rows]);
  const selectable = useCallback((id: string) => !stopIds.has(id), [stopIds]);
  const selection = useSelection(visibleIds, selectable);
  const assign = useAssign(() => router.refresh());
  const open = rows.find((r) => r.id === openId) ?? null;

  const counts = useMemo(() => {
    const c: Partial<Record<VendorFilter, number>> = { all: rows.length };
    for (const f of FILTERS) if (f.id !== "all") c[f.id] = filterVendorRows(rows, f.id, me, "").length;
    return c;
  }, [rows, me]);

  async function assignSelected(email: string | null) {
    if (!eventId || selection.selected.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const n = selection.selected.length;
      await assign(eventId, selection.selected.map((vendorId) => ({ vendorId, assigneeEmail: email })),
        email ? `已把 ${n} 家分配給${email === me ? "自己" : nameOf(email)}` : `已取消 ${n} 家的分配`);
      selection.clear();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const memberItems = [
    { label: "我自己", onSelect: () => void assignSelected(me) },
    ...members.filter((m) => m.email !== me).map((m) => ({ label: m.name, onSelect: () => void assignSelected(m.email) })),
    { kind: "separator" as const },
    { label: "取消分配", onSelect: () => void assignSelected(null) },
  ];

  return (
    <>
      <PageHeader
        title="廠商"
        icon={<IconVendor />}
        actions={
          <div className="flex items-center gap-2">
            {events.length > 0 && (
              <Select
                aria-label="選擇活動"
                value={eventId ?? ""}
                disabled={switching}
                aria-busy={switching || undefined}
                onChange={(e) => {
                  const href = `/workspace/vendors?activity=${encodeURIComponent(e.target.value)}`;
                  startRouteProgress();
                  startSwitching(() => router.push(href));
                }}
                className="h-7 w-40 text-table"
              >
                {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </Select>
            )}
            <label className="relative hidden sm:block">
              <span className="sr-only">搜尋廠商</span>
              <IconSearch size={14} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-text-faint" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={120} placeholder="搜尋廠商" className="h-7 w-44 pl-7 text-table" />
            </label>
            {addButton}
          </div>
        }
      />
      <PageBody width="full" className="space-y-3">
        {events.length === 0 && <Callout tone="info">還沒有活動。分配以活動為單位，先到首頁請 Agent 建立活動。</Callout>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FilterChips label="篩選廠商" items={FILTERS.map((f) => ({ ...f, count: counts[f.id] }))} value={filter} onChange={setFilter} />
          <label className="sm:hidden">
            <span className="sr-only">搜尋廠商</span>
            <Input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={120} placeholder="搜尋廠商" className="h-7 w-44 text-table" />
          </label>
        </div>
        {error && <Callout tone="error">{error}</Callout>}
        {rows.length === 0 ? (
          <EmptyState icon={<IconVendor />} title="廠商名單還是空的" description="匯入歷屆廠商資料，或用右上角新增廠商。" action={isLead ? <ButtonLink href="/import" size="sm">匯入舊資料</ButtonLink> : undefined} />
        ) : visible.length === 0 ? (
          <EmptyState icon={<IconSearch />} title="沒有符合條件的廠商" description="換個關鍵字，或切回「全部」。" />
        ) : (
          <Table maxHeight="calc(100vh - 11rem)">
            <THead>
              <tr>
                {isLead && (
                  <Th className={checkCellClass}>
                    <Checkbox aria-label="全選" checked={selection.allChecked} indeterminate={selection.someChecked} onChange={selection.toggleAll} disabled={!eventId} />
                  </Th>
                )}
                <Th>廠商名稱</Th>
                <Th>聯絡方式</Th>
                <Th>負責人</Th>
                <Th>狀態</Th>
                <Th>最後更新</Th>
              </tr>
            </THead>
            <TBody>
              {visible.map((r) => (
                <Tr key={r.id} interactive selected={selection.has(r.id)} onClick={() => setOpenId(r.id)}>
                  {isLead && (
                    <Td className={checkCellClass} onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        aria-label={r.stopContact ? `${r.name} 要求停止聯絡，不能分配` : `選取 ${r.name}`}
                        checked={selection.has(r.id)}
                        disabled={r.stopContact || !eventId}
                        onChange={() => selection.toggle(r.id)}
                      />
                    </Td>
                  )}
                  <Td className="font-medium">
                    <span className="flex items-center gap-2">
                      <Avatar name={r.name} shape="square" size={18} />
                      <span className="truncate">{r.name}</span>
                    </span>
                  </Td>
                  <Td className="max-w-56 truncate text-text-muted">
                    {r.email || r.contactInfo || r.phone || "—"}
                    {!r.email && !r.stopContact && <span className="ml-1.5 inline-flex items-center gap-0.5 text-caption text-orange-fg"><IconAlert size={12} />沒有 Email</span>}
                  </Td>
                  <Td>{r.assignee ? <Person name={nameOf(r.assignee)} /> : <span className="text-text-faint">—</span>}</Td>
                  <Td>{r.stopContact ? <StatusChip status="do_not_contact" /> : <StatusChip status={r.status} />}</Td>
                  <Td className="tabular-nums text-text-muted">{r.updatedAt ? dateFormat.format(new Date(r.updatedAt)) : "—"}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </PageBody>

      {isLead && (
        <BulkActionBar count={selection.selected.length} onClear={selection.clear}>
          <DropdownMenu
            side="top"
            items={memberItems}
            trigger={(props) => (
              <Button {...props} variant="primary" size="sm" disabled={busy}>{busy ? "分配中…" : "分配給 ▾"}</Button>
            )}
          />
        </BulkActionBar>
      )}

      <SidePanel
        open={open !== null}
        onClose={() => setOpenId(null)}
        title={open?.name ?? ""}
        subtitle={open ? (open.stopContact ? "這家廠商要求停止聯絡，不能分配或寄信。" : eventName ? `「${eventName}」：${open.assignee ? `由 ${nameOf(open.assignee)} 負責` : "還沒分配"}` : undefined) : undefined}
      >
        {open && <VendorDetail row={open} me={me} isLead={isLead} nameOf={nameOf} eventId={eventId} />}
      </SidePanel>
    </>
  );
}

function VendorDetail({ row, me, isLead, nameOf, eventId }: { row: VendorRow; me: string; isLead: boolean; nameOf: (e: string | null) => string; eventId: string | null }) {
  const current = row.events.find((e) => e.eventId === eventId);
  const canDraft = !row.stopContact && current && (isLead || current.assignee === me) && !["sent", "sending", "unknown"].includes(current.status);
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1 text-caption font-medium text-text-muted">聯絡資料</h3>
        <dl>
          <DetailRow label="Email">{row.email || "—"}</DetailRow>
          <DetailRow label="電話">{row.phone || "—"}</DetailRow>
          <DetailRow label="聯絡窗口">{row.contactPerson || "—"}</DetailRow>
          <DetailRow label="主要聯絡方式">{[row.contactMethod, row.contactInfo].filter(Boolean).join("：") || "—"}</DetailRow>
        </dl>
      </section>
      <section>
        <h3 className="mb-1 text-caption font-medium text-text-muted">備註</h3>
        <p className="whitespace-pre-wrap break-words text-table text-text">{row.note || "—"}</p>
      </section>
      <section>
        <h3 className="mb-1.5 text-caption font-medium text-text-muted">各活動的負責人與狀態</h3>
        {row.events.length === 0 ? (
          <p className="text-table text-text-faint">還沒有活動。</p>
        ) : (
          <ul className="divide-y divide-border rounded-control border border-border">
            {row.events.map((e) => (
              <li key={e.eventId} className="flex items-center gap-2 px-2.5 py-2 text-table">
                <span className="min-w-0 flex-1 truncate text-text">{e.eventName}</span>
                <span className="text-text-muted">{e.assignee ? nameOf(e.assignee) : "—"}</span>
                <StatusChip status={e.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {row.rejectNote && current?.status === "rejected" && <Callout tone="warning" title="公關長退回的原因">{row.rejectNote}</Callout>}
      <section className="flex flex-wrap gap-2">
        {canDraft && current && (
          <ButtonLink href={`/dashboard?ask=${encodeURIComponent(draftRequest(row.name, current.eventName))}`} variant="primary" size="sm" icon={<IconSparkle size={12} />}>
            請 Agent 擬稿
          </ButtonLink>
        )}
        {(isLead || current?.assignee === me) && current?.draftId && (
          <ButtonLink href="/tasks" variant="secondary" size="sm">到待辦看草稿</ButtonLink>
        )}
        {isLead && eventId && <ButtonLink href={`/mail?event=${encodeURIComponent(eventId)}`} variant="ghost" size="sm">邀約信頁</ButtonLink>}
      </section>
    </div>
  );
}
