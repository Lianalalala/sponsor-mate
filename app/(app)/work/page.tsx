import { redirect } from "next/navigation";

// M8：組員的「我的工作」併進待辦（/tasks）；舊網址轉過去。權限檢查在 /tasks 頁。
export default function WorkPage() {
  redirect("/tasks");
}
