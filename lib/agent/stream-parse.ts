// 前端讀 /api/agent 的 NDJSON 串流（M6 P1）。純函式：把收到的文字切成一行一個事件，最後不完整的一行留到下次。

export interface StepView {
  id: string;
  state: "running" | "done" | "error";
  label: string;
}

export function splitLines(buffer: string, chunk: string): { events: unknown[]; rest: string } {
  const lines = (buffer + chunk).split("\n");
  const rest = lines.pop() ?? "";
  const events: unknown[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // 壞掉的一行略過（不會發生在正常回應）
    }
  }
  return { events, rest };
}

/** 同一個工具的步驟用 id 合併（執行中 → 完成），保持出現順序 */
export function mergeStep(steps: readonly StepView[], step: StepView): StepView[] {
  const index = steps.findIndex((s) => s.id === step.id);
  if (index < 0) return [...steps, step];
  return steps.map((s, i) => (i === index ? step : s));
}
