import Link from "next/link";

import { Button, IconArrowRight, IconEvent, IconImport, IconSparkle } from "@/components/ui";
import { importDoneMessage, type HomeEmptyState } from "@/lib/agent/home-empty";

// 首頁新使用者引導（M6）：純顯示元件，不呼叫 AI、不讀資料。
// 註：lib/agent/__tests__/home-guide.test.ts 會直接轉譯這個檔案做離線 SSR 測試，只能 import 上面三個模組。

/** 輸入框下方的引導卡：建立活動（打開對話裡的建立活動卡片）、匯入舊資料（到 /import） */
export function GuideCards({ state, onCreateEvent }: { state: HomeEmptyState; onCreateEvent: () => void }) {
  const importCard = state.showImport && !state.importAsLink;
  if (!state.showCreateEvent && !importCard && !state.importAsLink) return null;
  return (
    <div className="space-y-2">
      {(state.showCreateEvent || importCard) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {state.showCreateEvent && (
            <button
              type="button"
              onClick={onCreateEvent}
              className="group flex flex-col items-start gap-1 rounded-card border border-border bg-canvas px-4 py-3 text-left hover:border-border-strong hover:bg-surface focus-visible:outline-2 focus-visible:outline-rose"
            >
              <span className="flex items-center gap-2 text-body font-medium text-text">
                <span className="flex size-5 items-center justify-center rounded-[4px] bg-orange-dot text-canvas"><IconEvent size={12} /></span>
                建立活動
              </span>
              <span className="text-table text-text-muted">上傳企劃書，Agent 幫你整理活動資料。</span>
            </button>
          )}
          {importCard && (
            <Link
              href="/import"
              prefetch={false}
              className="group flex flex-col items-start gap-1 rounded-card border border-border bg-canvas px-4 py-3 hover:border-border-strong hover:bg-surface focus-visible:outline-2 focus-visible:outline-rose"
            >
              <span className="flex items-center gap-2 text-body font-medium text-text">
                <span className="flex size-5 items-center justify-center rounded-[4px] bg-blue-dot text-canvas"><IconImport size={12} /></span>
                匯入舊資料
              </span>
              <span className="text-table text-text-muted">把歷屆廠商名單丟進來。</span>
              <span className="text-caption text-text-faint">沒有舊資料？可以略過</span>
            </Link>
          )}
        </div>
      )}
      {state.importAsLink && (
        <p className="text-caption text-text-faint">
          之後有歷屆廠商資料，可以到
          <Link href="/import" prefetch={false} className="mx-1 underline underline-offset-4 hover:text-text-muted">匯入舊資料</Link>
          補上。
        </p>
      )}
    </div>
  );
}

/** 匯入完成導回首頁時，對話區顯示的訊息（不呼叫 AI） */
export function ImportDoneNotice({ count, onCreateEvent }: { count: number; onCreateEvent: () => void }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3">
      <p className="flex items-center gap-2 text-body text-text">
        <IconSparkle size={14} className="text-text-muted" />
        {importDoneMessage(count)}
      </p>
      <div>
        <Button variant="primary" size="sm" icon={<IconArrowRight size={12} />} onClick={onCreateEvent}>建立活動</Button>
      </div>
    </div>
  );
}
