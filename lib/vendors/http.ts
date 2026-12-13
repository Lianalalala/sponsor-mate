// 新增／修改廠商 API（公關長）。Agent 確認卡與「廠商」頁表單共用。
//   POST /api/vendors  { action: "preview" | "add", name, email?, phone?, contactPerson?, industry?, note? }
//   POST /api/vendors  { action: "preview_update" | "update", id, patch: { name?, email?, phone?, contactPerson?, stopContact?, note? } }
// preview 只檢查不寫入；add／update 寫入前會用最新的①再檢查一次。

import { fail, guard, json } from "../events/http.ts";
import { addVendor, previewVendor, previewVendorUpdate, updateVendor, VendorAddError, type NewVendorInput, type VendorPatch } from "./add.ts";

const VENDOR_ID = /^V-\d+$/;
const text = (v: unknown) => (typeof v === "string" ? v : undefined);

function parsePatch(value: unknown): VendorPatch | null {
  if (typeof value !== "object" || value === null) return null;
  const p = value as Record<string, unknown>;
  const patch: VendorPatch = {};
  for (const key of ["name", "email", "phone", "contactPerson", "note"] as const) if (typeof p[key] === "string") patch[key] = p[key] as string;
  if (typeof p.stopContact === "boolean") patch.stopContact = p.stopContact;
  return Object.keys(patch).length > 0 ? patch : null;
}

export const vendorsHandler = guard(async (request, lead) => {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (b && (b.action === "preview_update" || b.action === "update")) {
    const patch = parsePatch(b.patch);
    if (typeof b.id !== "string" || !VENDOR_ID.test(b.id) || !patch) return fail(400, "資料格式不正確，請重新整理頁面再試。");
    if (b.action === "preview_update") {
      const checked = await previewVendorUpdate(lead, b.id, patch);
      return checked.ok ? json({ ok: true, preview: checked }) : fail(400, checked.message);
    }
    return json({ ok: true, vendor: await updateVendor(lead, b.id, patch) });
  }
  if (!b || (b.action !== "preview" && b.action !== "add") || typeof b.name !== "string") return fail(400, "資料格式不正確，請重新整理頁面再試。");
  const input: NewVendorInput = {
    name: b.name, email: text(b.email), phone: text(b.phone), contactPerson: text(b.contactPerson), industry: text(b.industry), note: text(b.note),
  };
  if (b.action === "preview") {
    const checked = await previewVendor(lead, input);
    return checked.ok ? json({ ok: true, preview: checked.preview }) : fail(400, checked.message);
  }
  return json({ ok: true, vendor: await addVendor(lead, input) });
}, [VendorAddError]);
