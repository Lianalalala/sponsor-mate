import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireRole } from "../require-role";
import { PageSkeleton } from "@/components/ui/skeleton";
async function Vendors() { await requireRole("member"); return redirect("/workspace/vendors"); }
export default function VendorsPage() { return <Suspense fallback={<PageSkeleton variant="table" title="廠商" />}><Vendors /></Suspense>; }
