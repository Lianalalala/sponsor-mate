import Link from "next/link";

// 共用的頂部導覽列：組員頁、之後的公關長頁都用這個。
// 「廠商」「活動」頁還沒做，先顯示成不能點的灰字。

export type NavKey = "work" | "vendors" | "activities";

const NAV_ITEMS: { key: NavKey; label: string; href?: string }[] = [
  { key: "work", label: "我的工作", href: "/work" },
  { key: "vendors", label: "廠商" },
  { key: "activities", label: "活動" },
];

export interface AppHeaderProps {
  active: NavKey;
  clubName: string;
  userName: string;
  roleLabel: string;
}

export default function AppHeader({ active, clubName, userName, roleLabel }: AppHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E6EA] bg-white px-4 py-3 sm:px-8">
      <div className="flex flex-wrap items-center gap-4 sm:gap-7">
        <Link href="/" className="text-[17px] font-bold tracking-tight text-[#1B1F24]">
          sponsor-mate
        </Link>
        <nav aria-label="主選單" className="flex flex-wrap gap-1">
          {NAV_ITEMS.map((item) => {
            const base = "rounded-lg px-3 py-2 text-sm";
            if (item.key === active && item.href) {
              return (
                <Link key={item.key} href={item.href} aria-current="page" className={`${base} bg-[#EEF2FC] font-semibold text-[#2952CC]`}>
                  {item.label}
                </Link>
              );
            }
            if (item.href) {
              return (
                <Link key={item.key} href={item.href} className={`${base} text-[#3F4752] hover:bg-[#F0F1F3]`}>
                  {item.label}
                </Link>
              );
            }
            return (
              <span key={item.key} aria-disabled="true" title="尚未開放" className={`${base} cursor-not-allowed text-[#8A929C]`}>
                {item.label}
              </span>
            );
          })}
        </nav>
      </div>
      <div className="flex items-center gap-3 text-[13px] text-[#5B6470]">
        <span>{clubName}</span>
        <span aria-hidden="true" className="h-4 w-px bg-[#E3E6EA]" />
        <span className="font-medium text-[#1B1F24]">{userName}</span>
        <span className="rounded-full bg-[#F0F1F3] px-2 py-0.5 text-[#3F4752]">{roleLabel}</span>
      </div>
    </header>
  );
}
