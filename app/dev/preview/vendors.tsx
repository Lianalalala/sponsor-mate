"use client";

import { useState } from "react";

import {
  Avatar, BulkActionBar, Button, ButtonLink, checkCellClass, IconAlert, IconClose, IconPlus, IconSearch, IconSparkle, IconVendor, Input, Person, Select,
  StatusChip, Table, TBody, Td, Th, THead, Tr,
} from "@/components/ui";
import { Checkbox, DetailRow, DropdownMenu, FilterChips } from "@/components/ui/client";
import { filterVendorRows, type VendorFilter, type VendorRow } from "@/lib/assignments/vendor-rows";

import { EVENTS, LEAD, MEMBERS, nameOf, VENDOR_ROWS } from "./data";
import { PreviewSection, Screen } from "./frame";

// 廠商頁（M7）：真正的 vendors-table.tsx 會用 /api/assignments 寫入、SidePanel 是全螢幕的 <dialog>，
// 這裡用同一套 components/ui 照它的樣式畫靜態版本：表格＋已勾選 3 家的批次操作列＋右側詳情面板（直接攤開）。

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

function DetailPanel({ row }: { row: VendorRow }) {
  return (
    <aside aria-label={`${row.name} 詳情`} className="flex min-w-0 flex-col border-t border-border bg-canvas lg:border-t-0 lg:border-l">
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
        <h3 className="truncate text-body font-semibold">{row.name}</h3>
        <button type="button" aria-label="關閉面板" className="rounded-control p-1 text-text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-rose">
          <IconClose />
        </button>
      </div>
      <div className="border-b border-border px-4 py-2 text-table text-text-muted">「耶誕舞會」：{row.assignee ? `由 ${nameOf(row.assignee)} 負責` : "還沒分配"}</div>
      <div className="space-y-5 px-4 pt-4 pb-24">
        <section>
          <h4 className="mb-1 text-caption font-medium text-text-muted">聯絡資料</h4>
          <dl>
            <DetailRow label="Email">{row.email || "—"}</DetailRow>
            <DetailRow label="電話">{row.phone || "—"}</DetailRow>
            <DetailRow label="聯絡窗口">{row.contactPerson || "—"}</DetailRow>
            <DetailRow label="主要聯絡方式">{[row.contactMethod, row.contactInfo].filter(Boolean).join("：") || "—"}</DetailRow>
          </dl>
        </section>
        <section>
          <h4 className="mb-1 text-caption font-medium text-text-muted">備註</h4>
          <p className="whitespace-pre-wrap break-words text-table text-text">{row.note || "—"}</p>
        </section>
        <section>
          <h4 className="mb-1.5 text-caption font-medium text-text-muted">各活動的負責人與狀態</h4>
          <ul className="divide-y divide-border rounded-control border border-border">
            {row.events.map((e) => (
              <li key={e.eventId} className="flex items-center gap-2 px-2.5 py-2 text-table">
                <span className="min-w-0 flex-1 truncate text-text">{e.eventName}</span>
                <span className="text-text-muted">{e.assignee ? nameOf(e.assignee) : "—"}</span>
                <StatusChip status={e.status} />
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-wrap gap-2">
          <ButtonLink href="/dashboard" variant="primary" size="sm" icon={<IconSparkle size={12} />}>請 Agent 擬稿</ButtonLink>
          <ButtonLink href="/tasks" variant="secondary" size="sm">到待辦看草稿</ButtonLink>
          <ButtonLink href="/mail" variant="ghost" size="sm">邀約信頁</ButtonLink>
        </section>
      </div>
    </aside>
  );
}

export default function VendorsSection() {
  const [filter, setFilter] = useState<VendorFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(["V010", "V011", "V012"]));
  const visible = filterVendorRows(VENDOR_ROWS, filter, LEAD.email, "");
  const eligible = visible.filter((r) => !r.stopContact).map((r) => r.id);
  const allChecked = eligible.length > 0 && eligible.every((id) => selected.has(id));
  const someChecked = !allChecked && eligible.some((id) => selected.has(id));
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const counts: Partial<Record<VendorFilter, number>> = Object.fromEntries(FILTERS.map((f) => [f.id, filterVendorRows(VENDOR_ROWS, f.id, LEAD.email, "").length]));
  const openRow = VENDOR_ROWS.find((r) => r.id === "V001")!;
  const memberItems = [
    { label: "我自己" },
    ...MEMBERS.filter((m) => m.email !== LEAD.email).map((m) => ({ label: m.name })),
    { kind: "separator" as const },
    { label: "取消分配" },
  ];

  return (
    <PreviewSection id="vendors" title="廠商" description="Attio 式表格：活動選擇器、篩選 chip、勾選後底部浮出批次操作列、點一列打開右側詳情面板。">
      <Screen
        label="公關長：已勾選 3 家、右側打開「示範咖啡」"
        title="廠商"
        icon={<IconVendor />}
        bodyClassName="p-0"
        actions={
          <div className="flex items-center gap-2">
            <Select aria-label="選擇活動" defaultValue="ev-xmas" className="h-7 w-40 text-table">
              {EVENTS.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
            <label className="relative hidden sm:block">
              <span className="sr-only">搜尋廠商</span>
              <IconSearch size={14} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-text-faint" />
              <Input readOnly placeholder="搜尋廠商" className="h-7 w-44 pl-7 text-table" />
            </label>
            <Button variant="primary" size="sm" icon={<IconPlus size={12} />}>新增廠商</Button>
          </div>
        }
      >
        <div className="grid lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-3 px-4 pt-5 pb-24 sm:px-6">
            <FilterChips label="篩選廠商" items={FILTERS.map((f) => ({ ...f, count: counts[f.id] }))} value={filter} onChange={setFilter} />
            <Table>
              <THead>
                <tr>
                  <Th className={checkCellClass}>
                    <Checkbox aria-label="全選" checked={allChecked} indeterminate={someChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(eligible))} />
                  </Th>
                  <Th>廠商名稱</Th>
                  <Th>聯絡方式</Th>
                  <Th>負責人</Th>
                  <Th>狀態</Th>
                  <Th>最後更新</Th>
                </tr>
              </THead>
              <TBody>
                {visible.map((r) => (
                  <Tr key={r.id} interactive selected={selected.has(r.id) || r.id === openRow.id}>
                    <Td className={checkCellClass}>
                      <Checkbox
                        aria-label={r.stopContact ? `${r.name} 要求停止聯絡，不能分配` : `選取 ${r.name}`}
                        checked={selected.has(r.id)}
                        disabled={r.stopContact}
                        onChange={() => toggle(r.id)}
                      />
                    </Td>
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
          </div>
          <DetailPanel row={openRow} />
        </div>
        <BulkActionBar count={selected.size} onClear={() => setSelected(new Set())}>
          <DropdownMenu
            side="top"
            items={memberItems}
            trigger={(props) => <Button {...props} variant="primary" size="sm">分配給 ▾</Button>}
          />
        </BulkActionBar>
      </Screen>
    </PreviewSection>
  );
}
