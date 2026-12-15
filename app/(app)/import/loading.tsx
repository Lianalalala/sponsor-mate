import { PageSkeleton } from "@/components/ui/skeleton";

// 換頁時先顯示跟頁面版型一樣的骨架（M2）；側邊欄在 layout，不會重新出骨架。
export default function Loading() {
  return <PageSkeleton variant="form" title="匯入舊資料" actions={false} />;
}
