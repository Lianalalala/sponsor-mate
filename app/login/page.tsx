import type { Metadata } from "next";
import { Suspense } from "react";

import BrandLogo from "@/app/components/brand-logo";

import LoginStatus from "./status";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "登入" };

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <main className="flex min-h-screen flex-1 flex-col items-center bg-surface px-4 py-12 text-text sm:py-20">
      <BrandLogo />
      <div className="mt-6 w-full max-w-sm rounded-card border border-border bg-canvas px-6 py-8">
        <h1 className="text-display font-semibold text-text">登入 Sponsor Mate</h1>
        <p className="mt-1 text-body text-text-muted">用社團成員的 Google 帳號登入。</p>
        <Suspense fallback={<Skeleton className="mt-6 h-8 w-full" />}>
          <LoginStatus searchParams={props.searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
