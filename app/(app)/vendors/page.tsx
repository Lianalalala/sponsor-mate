import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireRole } from "../require-role";
async function Vendors() { await requireRole("member"); return redirect("/workspace/vendors"); }
export default function VendorsPage() { return <Suspense fallback={<p role="status">正在確認廠商資料權限…</p>}><Vendors /></Suspense>; }
