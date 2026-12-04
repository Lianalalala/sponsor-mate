"use client";

import { ACTION_LABEL, TODO_SOURCE_LABEL, type Todo, type TodoSource } from "@/lib/member-page/types";
import { sortTodos, todoDateLabel } from "@/lib/member-page/view";

import type { RunAction } from "./member-workspace";

const SOURCE_STYLE: Record<TodoSource, string> = {
  system: "bg-[#E8EEFB] text-[#24439E]",
  lead: "bg-[#EEEAFB] text-[#4B3AA8]",
};

export function SourceTag({ source }: { source: TodoSource }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${SOURCE_STYLE[source]}`}>
      {TODO_SOURCE_LABEL[source]}
    </span>
  );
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
    <section aria-labelledby="todo-heading" className="rounded-xl border border-[#E3E6EA] bg-white px-4 py-5 sm:px-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <h1 id="todo-heading" className="text-lg font-bold">
          我的待辦 <span className="text-sm font-normal text-[#5B6470]">還有 {remaining} 件</span>
        </h1>
        <div className="flex gap-2 text-xs">
          <SourceTag source="system" />
          <SourceTag source="lead" />
        </div>
      </div>

      <ol className="flex flex-col">
        {sorted.map((todo, index) => {
          const label = todoDateLabel(todo.date, today);
          const done = doneIds.has(todo.id);
          // 第一件還沒做的用實心按鈕，其他用外框，視覺上知道先做哪件
          const isNext = !done && sorted.findIndex((t) => !doneIds.has(t.id)) === index;
          return (
            <li key={todo.id} className={`flex flex-wrap items-center gap-4 border-t border-[#F0F1F3] py-3 ${done ? "opacity-50" : ""}`}>
              <div className={`w-14 shrink-0 font-semibold ${label.urgent && !done ? "text-[#B4361F]" : ""}`}>
                {label.main}
                <div className="text-xs font-normal text-[#5B6470]">{label.sub}</div>
              </div>
              <div className="min-w-[200px] flex-1">
                <div className="font-semibold">
                  <span className={done ? "line-through" : ""}>{todo.title}</span> <SourceTag source={todo.source} />
                </div>
                <div className="mt-0.5 text-[#5B6470]">{todo.detail}</div>
              </div>
              {done ? (
                <span className="min-w-24 text-center text-[#1E6B3A]">已處理</span>
              ) : (
                <button
                  type="button"
                  onClick={() => onAction(todo.action, todo.vendorId, todo.activityId)}
                  className={`min-h-10 min-w-24 rounded-lg px-3.5 font-semibold ${
                    isNext
                      ? "bg-[#2952CC] text-white hover:bg-[#1D3C99]"
                      : "border border-[#C9CED6] bg-white text-[#1B1F24] hover:border-[#2952CC]"
                  }`}
                >
                  {ACTION_LABEL[todo.action]}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
