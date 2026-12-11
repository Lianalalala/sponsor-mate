import type { Stats } from "@/lib/lead-page/view";

// 數字列：待審、結果不明、新廠商提案、今日已寄 n/30、待分配廠商

function Stat({ label, value, suffix, alert }: { label: string; value: number; suffix?: string; alert?: boolean }) {
  return (
    <div className={`rounded-xl border px-4 py-3.5 ${alert ? "border-[#F2C9BC] bg-[#FFF6F3]" : "border-[#E3E6EA] bg-white"}`}>
      <dt className={`text-xs ${alert ? "text-[#9A3412]" : "text-[#5B6470]"}`}>{label}</dt>
      <dd className={`mt-1 text-[26px] font-bold ${alert ? "text-[#9A3412]" : ""}`}>
        {value}
        {suffix && <span className="text-[15px] font-medium text-[#5B6470]">{suffix}</span>}
      </dd>
    </div>
  );
}

export default function StatsRow({ stats }: { stats: Stats }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(128px,1fr))] gap-3">
      <Stat label="待審" value={stats.reviews} />
      {/* 有結果不明時才用橘色提醒 */}
      <Stat label="結果不明" value={stats.unknown} alert={stats.unknown > 0} />
      <Stat label="新廠商提案" value={stats.proposals} />
      <Stat label="今日已寄" value={stats.sentToday} suffix={` / ${stats.dailyLimit}`} alert={stats.sentToday >= stats.dailyLimit} />
      <Stat label="待分配廠商" value={stats.unassignedVendors} />
    </dl>
  );
}
