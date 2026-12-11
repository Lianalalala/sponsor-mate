import Image from "next/image";

export function BrandMark({ size = 48, alt = "", preload = false }: {
  size?: number;
  alt?: string;
  preload?: boolean;
}) {
  return (
    <Image
      src="/brand/sponsor-mate-mark.svg"
      width={size}
      height={size}
      alt={alt}
      preload={preload}
      unoptimized
      className="shrink-0"
    />
  );
}

export default function BrandLogo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark preload />
      <span className="flex flex-col">
        <span className="text-[20px] leading-tight font-semibold tracking-[-0.04em] text-[#5B3D46]">
          Sponsor Mate
        </span>
        <span className="mt-1 text-[10px] leading-tight font-medium tracking-[0.15em] text-[#95616C]">
          最強一人公關部
        </span>
      </span>
    </span>
  );
}
