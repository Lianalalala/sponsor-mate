// 還沒做的頁面先放這個，讓側邊欄每一項都點得到。

export default function ComingSoon({ title, description }: { title: string; description: string }) {
  return (
    <div className="px-4 py-6 sm:px-8">
      <h1 className="text-[22px] font-bold">{title}</h1>
      <div className="mt-5 rounded-xl border border-dashed border-line-strong bg-white px-6 py-10 text-center text-ink-muted">
        <p className="font-medium text-ink">這一頁還在做</p>
        <p className="mt-1">{description}</p>
      </div>
    </div>
  );
}
