import type { ReactNode } from "react";

// M2：原本這裡還有一層 WorkspaceGate（又查一次登入者，fallback 是一行文字）。
// 現在權限檢查統一在每一頁的 requireRole（伺服器端），跟側邊欄共用同一次查詢，這層只剩外框。
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <main className="min-w-0 flex-1 text-text">{children}</main>;
}
