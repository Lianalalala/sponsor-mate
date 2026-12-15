import { IconHome } from "@/components/ui/icons";
import { PageSkeleton } from "@/components/ui/skeleton";

// 換頁時先顯示跟頁面版型一樣的骨架（M2）；側邊欄在 layout，不會重新出骨架。
// F3：頁首（圖示、右側有無按鈕）與內容寬度對齊真正的頁面，換上時不跳動。
export default function Loading() {
  return <PageSkeleton variant="chat" title="首頁" icon={<IconHome />} actions={false} />;
}
