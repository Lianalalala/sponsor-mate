import { IconTasks } from "@/components/ui/icons";
import { PageSkeleton } from "@/components/ui/skeleton";

// 換頁時先顯示跟頁面版型一樣的骨架（M2）；側邊欄在 layout，不會重新出骨架。
// F3：頁首（圖示、右側有無按鈕）與內容寬度對齊真正的頁面，換上時不跳動。
export default function Loading() {
  return <PageSkeleton variant="list" title="待辦" icon={<IconTasks />} actions={false} width="narrow" />;
}
