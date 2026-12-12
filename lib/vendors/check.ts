// 新增廠商的檢查規則（純函式，不連 Sheets；lib/vendors/add.ts 與測試共用）

import { vendorKey } from "../vendor-import/plan.ts";
import { cleanEmail } from "../washing/email.ts";
import { cleanVendorName } from "../washing/pipeline.ts";
import type { SheetRow, VendorColumn } from "../washing/write-plan.ts";

export interface NewVendorInput {
  name: string;
  email?: string;
  phone?: string;
  contactPerson?: string;
  industry?: string;
  note?: string;
}
export interface VendorPreview {
  id: string;
  name: string;
  email: string;
  phone: string;
  contactPerson: string;
  industry: string;
  note: string;
  method: string;
  /** 名稱相似、但不算重複的既有廠商（提醒用） */
  similar: { id: string; name: string }[];
}
export type VendorCheck = { ok: true; preview: VendorPreview; row: SheetRow<VendorColumn> } | { ok: false; message: string };

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\r\n\t]+/gu, " ").trim().slice(0, max) : "");

/** 純函式：檢查並組出要寫進①的一列 */
export function checkNewVendor(
  input: NewVendorInput,
  existing: readonly { id: string; name: string; email: string | null }[],
  meta: { now: string; by: string },
): VendorCheck {
  const name = cleanVendorName(clip(input.name, 100));
  if (!name) return { ok: false, message: "請填廠商名稱。" };
  const emailRaw = clip(input.email, 254);
  let email = "";
  if (emailRaw) {
    const checked = cleanEmail(emailRaw);
    if (checked.candidates.length !== 1) return { ok: false, message: `「${emailRaw}」不是有效的 Email。` };
    email = checked.candidates[0];
  }
  const key = vendorKey(name);
  const sameName = existing.find((v) => vendorKey(v.name) === key);
  if (sameName) return { ok: false, message: `①已經有同名廠商「${sameName.name}」（${sameName.id}），不重複新增。` };
  const sameEmail = email ? existing.find((v) => v.email && v.email.toLowerCase() === email.toLowerCase()) : undefined;
  if (sameEmail) return { ok: false, message: `這個 Email 已經是「${sameEmail.name}」（${sameEmail.id}）的聯絡信箱，請確認是不是同一家。` };

  const similar = existing
    .filter((v) => { const k = vendorKey(v.name); return k.length >= 2 && (k.includes(key) || key.includes(k)); })
    .slice(0, 5)
    .map((v) => ({ id: v.id, name: v.name }));
  let max = 0;
  for (const v of existing) { const m = /^V-(\d+)$/.exec(v.id); if (m) max = Math.max(max, Number(m[1])); }
  const id = `V-${String(max + 1).padStart(4, "0")}`;
  const phone = clip(input.phone, 50);
  const method = email ? "Email" : phone ? "電話" : "";

  const preview: VendorPreview = {
    id, name, email, phone, method, similar,
    contactPerson: clip(input.contactPerson, 50), industry: clip(input.industry, 50), note: clip(input.note, 300),
  };
  const row: SheetRow<VendorColumn> = {
    廠商ID: id, 廠商名稱: name, 產業類別: preview.industry, 聯絡窗口: preview.contactPerson, 窗口職稱: "",
    主要聯絡方式: method, 主要聯絡資訊: method === "電話" ? phone : "", Email: email, 電話: phone,
    其他聯絡管道: "", 聯絡備註: "", 廠商主動要求停止聯絡: "否", 備註: preview.note,
    資料來源: "系統手動新增", 最後更新時間: meta.now, 最後更新人: meta.by,
  };
  return { ok: true, preview, row };
}


/** 可以修改的欄位（廠商ID、資料來源不能改） */
export interface VendorPatch {
  name?: string;
  email?: string;
  phone?: string;
  contactPerson?: string;
  stopContact?: boolean;
  note?: string;
}
export interface VendorChange { column: VendorColumn; before: string; after: string }
export type VendorUpdateCheck =
  | { ok: true; id: string; name: string; changes: VendorChange[]; cells: Partial<Record<VendorColumn, string>> }
  | { ok: false; message: string };

/**
 * 純函式：current 是①那一列目前的值；others 是其他廠商（不含自己），用來檢查改名／改 Email 後會不會重複。
 * 主要聯絡方式跟著 Email 調整：原本空白、補了 Email → Email；原本是 Email、Email 被清空 → 有電話就改電話，否則空白。
 */
export function checkVendorUpdate(
  current: Readonly<Record<VendorColumn, string>>,
  patch: VendorPatch,
  others: readonly { id: string; name: string; email: string | null }[],
  meta: { now: string; by: string },
): VendorUpdateCheck {
  const next: Partial<Record<VendorColumn, string>> = {};
  if (patch.name !== undefined) {
    const name = cleanVendorName(clip(patch.name, 100));
    if (!name) return { ok: false, message: "廠商名稱不能空白。" };
    const same = others.find((v) => vendorKey(v.name) === vendorKey(name));
    if (same) return { ok: false, message: `①已經有同名廠商「${same.name}」（${same.id}）。` };
    next.廠商名稱 = name;
  }
  if (patch.email !== undefined) {
    const raw = clip(patch.email, 254);
    let email = "";
    if (raw) {
      const checked = cleanEmail(raw);
      if (checked.candidates.length !== 1) return { ok: false, message: `「${raw}」不是有效的 Email。` };
      email = checked.candidates[0];
      const same = others.find((v) => v.email && v.email.toLowerCase() === email.toLowerCase());
      if (same) return { ok: false, message: `這個 Email 已經是「${same.name}」（${same.id}）的聯絡信箱。` };
    }
    next.Email = email;
  }
  if (patch.phone !== undefined) next.電話 = clip(patch.phone, 50);
  if (patch.contactPerson !== undefined) next.聯絡窗口 = clip(patch.contactPerson, 50);
  if (patch.note !== undefined) next.備註 = clip(patch.note, 300);
  if (patch.stopContact !== undefined) next.廠商主動要求停止聯絡 = patch.stopContact ? "是" : "否";

  const email = next.Email ?? current.Email;
  const phone = next.電話 ?? current.電話;
  if (next.Email !== undefined) {
    if (email && !current.主要聯絡方式) next.主要聯絡方式 = "Email";
    if (!email && current.主要聯絡方式 === "Email") {
      next.主要聯絡方式 = phone ? "電話" : "";
      next.主要聯絡資訊 = phone;
    }
  }

  const changes: VendorChange[] = [];
  const cells: Partial<Record<VendorColumn, string>> = {};
  for (const [column, after] of Object.entries(next) as [VendorColumn, string][]) {
    const before = String(current[column] ?? "");
    if (before !== after) { changes.push({ column, before, after }); cells[column] = after; }
  }
  if (changes.length === 0) return { ok: false, message: "沒有要修改的內容。" };
  cells.最後更新時間 = meta.now;
  cells.最後更新人 = meta.by;
  return { ok: true, id: current.廠商ID, name: next.廠商名稱 ?? current.廠商名稱, changes, cells };
}
