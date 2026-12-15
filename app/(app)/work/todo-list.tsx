"use client";

import { Badge, Button, cn, type Tone } from "@/components/ui";
import { ACTION_LABEL, TODO_SOURCE_LABEL, type Todo, type TodoSource } from "@/lib/member-page/types";
import { sortTodos, todoDateLabel } from "@/lib/member-page/view";

import type { RunAction } from "./member-workspace";

const SOURCE_TONE: Record<TodoSource, Tone> = {
  system: "blue",
  lead: "purple",
};

export function SourceTag({ source }: { source: TodoSource }) {
  return <Badge tone={SOURCE_TONE[source]}>{TODO_SOURCE_LABEL[source]}</Badge>;
}

export default function TodoList({
  todos,
  today,
  doneIds,
  onAction,
}: {
  todos: Todo[];
  today: string;
  doneIds: ReadonlySet<string>;
  onAction: RunAction;
}) {
  const sorted = sortTodos(todos);
  const remaining = sorted.filter((t) => !doneIds.has(t.id)).length;

  return (
    <section aria-labelledby="todo-heading" className="rounded-card border border-border bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h1 id="todo-heading" className="text-body font-semibold text-text">
          我的待辦 <span className="text-table font-normal text-text-muted tabular-nums">還有 {remaining} 件</span>
        </h1>
        <div className="flex gap-2">
          <SourceTag source="system" />
          <SourceTag source="lead" />
        </div>
      </div>

      <ol className="flex flex-col divide-y divide-border">
        {sorted.map((todo, index) => {
          const label = todoDateLabel(todo.date, today);
          const done = doneIds.has(todo.id);
          // 第一件還沒做的用實心按鈕，其他用外框，視覺上知道先做哪件
          const isNext = !done && sorted.findIndex((t) => !doneIds.has(t.id)) === index;
          return (
            <li key={todo.id} className={cn("flex flex-wrap items-center gap-4 px-4 py-2.5", done && "opacity-50")}>
              <div className={cn("w-14 shrink-0 text-table font-medium tabular-nums", label.urgent && !done ? "text-red-fg" : "text-text")}>
                {label.main}
                <div className="text-caption font-normal text-text-muted">{label.sub}</div>
              </div>
              <div className="min-w-[200px] flex-1">
                <div className="flex flex-wrap items-center gap-2 text-body font-medium text-text">
                  <span className={done ? "line-through" : ""}>{todo.title}</span> <SourceTag source={todo.source} />
                </div>
                <div className="mt-0.5 text-table text-text-muted">{todo.detail}</div>
              </div>
              {done ? (
                <span className="min-w-24 text-center text-table text-green-fg">已處理</span>
              ) : (
                <Button variant={isNext ? "primary" : "secondary"} size="sm" onClick={() => onAction(todo.action, todo.vendorId, todo.activityId)}>
                  {ACTION_LABEL[todo.action]}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
