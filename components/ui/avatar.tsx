import { cn } from "./cn";

/** 取姓名第一個字（中英文都可） */
export function initialOf(name: string): string {
  const first = [...(name.trim() || "?")][0];
  return first.toUpperCase();
}

// 用名字算出固定的色調，同一個人永遠同一色（只用狀態色 token，不寫死色碼）
const TONES = ["bg-blue-bg text-blue-fg", "bg-purple-bg text-purple-fg", "bg-green-bg text-green-fg", "bg-orange-bg text-orange-fg", "bg-yellow-bg text-yellow-fg", "bg-rose-soft text-rose-strong"];
function toneFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return TONES[h % TONES.length];
}

/** 姓名字首頭像。shape="square" 用在社團（Attio 的 workspace 方塊頭像）。 */
export function Avatar({ name, size = 20, shape = "circle", className }: { name: string; size?: number; shape?: "circle" | "square"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-semibold select-none",
        shape === "circle" ? "rounded-full" : "rounded-control",
        shape === "square" ? "bg-rose-strong text-canvas" : toneFor(name),
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.45)) }}
    >
      {initialOf(name)}
    </span>
  );
}

/** 頭像＋名字 */
export function Person({ name, sub, size = 20, className }: { name: string; sub?: string; size?: number; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <Avatar name={name} size={size} />
      <span className="min-w-0 truncate">
        {name}
        {sub && <span className="ml-1.5 text-text-faint">{sub}</span>}
      </span>
    </span>
  );
}
