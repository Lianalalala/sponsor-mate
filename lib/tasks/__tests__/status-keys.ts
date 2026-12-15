// 測試用：從 components/ui/status-chip.tsx 讀出 STATUS 的 key（不 import .tsx，避免 JSX）。
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../../components/ui/status-chip.tsx", import.meta.url), "utf8");
const block = source.slice(source.indexOf("export const STATUS = {"), source.indexOf("} as const satisfies"));
export const STATUS_KEYS: string[] = [...block.matchAll(/^\s+([a-z_]+): \{ label:/gm)].map((m) => m[1]);
