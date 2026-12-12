import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireRole } from "../require-role";
async function Activities() { await requireRole("member"); return redirect("/workspace/activities"); }
export default function ActivitiesPage() { return <Suspense fallback={<p role="status">正在確認活動資料權限…</p>}><Activities /></Suspense>; }
