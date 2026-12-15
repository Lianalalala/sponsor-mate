"use client";

import { useState } from "react";

import { Tabs, TabPanel } from "@/components/ui/tabs";

import { BrowserFrame, MockApp, type PreviewScreen } from "./mock-app";

// Hero 底下的大產品預覽：3 個分頁切換不同的 App 畫面（靜態示範、資料虛構）。

const TABS: Array<{ id: PreviewScreen; label: string; url: string }> = [
  { id: "agent", label: "跟 Agent 說一聲就擬好信", url: "sponsor-mate.example/dashboard" },
  { id: "assign", label: "分配廠商給組員", url: "sponsor-mate.example/workspace/vendors" },
  { id: "import", label: "舊資料一次匯入", url: "sponsor-mate.example/import" },
];
const TABS_ID = "landing-preview";

export function ProductPreview() {
  const [screen, setScreen] = useState<PreviewScreen>("agent");
  const current = TABS.find((t) => t.id === screen)!;
  return (
    <div className="w-full">
      <Tabs
        items={TABS.map(({ id, label }) => ({ id, label }))}
        value={screen}
        onChange={setScreen}
        label="產品預覽"
        idPrefix={TABS_ID}
        className="mx-auto mb-4 max-w-full justify-start overflow-x-auto sm:justify-center"
      />
      <TabPanel id={screen} tabsId={TABS_ID}>
        <BrowserFrame url={current.url}>
          <div className="h-110 sm:h-120" aria-label={`示範畫面：${current.label}`} role="img">
            <MockApp screen={screen} />
          </div>
        </BrowserFrame>
      </TabPanel>
    </div>
  );
}
