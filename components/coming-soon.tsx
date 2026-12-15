import type { ReactNode } from "react";

import { EmptyState, IconClock, PageBody, PageHeader } from "@/components/ui";

// 內容還沒上線的頁面先放這個，讓側邊欄每一項都點得到。

export default function ComingSoon({ title, description, icon }: { title: string; description: string; icon?: ReactNode }) {
  return (
    <>
      <PageHeader title={title} icon={icon} />
      <PageBody>
        <div className="rounded-card border border-border">
          <EmptyState icon={<IconClock />} title={`${title}尚未開放`} description={description} />
        </div>
      </PageBody>
    </>
  );
}
