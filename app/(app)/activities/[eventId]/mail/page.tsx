import { redirect } from "next/navigation";
import { Suspense } from "react";

// 12/12：邀約信搬到側邊欄的「邀約信」頁，舊網址轉過去並選好這個活動。
// params 要在 <Suspense> 裡面讀（cacheComponents 的規定）。
async function Redirect({ params }: { params: PageProps<"/activities/[eventId]/mail">["params"] }) {
  const { eventId } = await params;
  redirect(`/mail?event=${encodeURIComponent(decodeURIComponent(eventId))}`);
  return null;
}

export default function Page(props: PageProps<"/activities/[eventId]/mail">) {
  return (
    <Suspense fallback={<p className="px-8 py-6 text-text-muted">正在前往邀約信…</p>}>
      <Redirect params={props.params} />
    </Suspense>
  );
}
